import "dotenv/config";
import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Server, type Socket } from "socket.io";
import {
  verifyToken,
  type StaffRole,
  type StaffTokenPayload,
  type TrackTokenPayload,
} from "../lib/jwt";
import { db } from "../lib/db";
import { deriveRestaurantStatus, isRestaurantAccessible, type DerivedRestaurantStatus } from "../lib/tenancy";
import { REALTIME } from "../lib/realtime";

const PORT = Number(process.env.REALTIME_PORT ?? 3001);
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ORIGINS = (process.env.SOCKET_CORS_ORIGIN ?? "http://localhost:3000,http://127.0.0.1:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Periodic revalidation cadence for connected staff sockets (seconds).
const REVALIDATE_SECONDS = Number(process.env.REALTIME_REVALIDATE_SECONDS ?? 60);
const REVALIDATE_MS = REVALIDATE_SECONDS * 1000;

// Explicit allowlists for the internal emit endpoint (ISSUE 5).
const ALLOWED_EVENTS = new Set([
  "order:created",
  "order:status",
  "order:paid",
  "order:updated",
  "tables:changed",
  "service:request",
  "service:resolved",
  "approval:request",
  "approval:decided",
  "shift:started",
  "review:private",
  "session:revoked",
]);

// Tenant-scoped room names only (no insecure global rooms).
const ROOM_PATTERN =
  /^restaurant:[A-Za-z0-9_-]+:(staff|owners|kds|order:[A-Za-z0-9_-]+|track:[A-Za-z0-9_-]+)$/;

type SocketAuth = {
  staffId: string | null;
  role: StaffRole | null;
  restaurantId: string | null;
  token: string | null;
  rooms: Set<string>;
  revalidateTimer?: NodeJS.Timeout;
};

function sendJson(response: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  response.end(payload);
}

function readBody(request: IncomingMessage, maxBytes = 512 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function keyMatches(actual: string | undefined): boolean {
  const expected = process.env.INTERNAL_API_KEY;
  if (!actual || !expected) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Database-backed staff authentication (ISSUE 2). Reuses the shared tenancy
 * logic so socket auth and HTTP auth apply identical rules: JWT signature +
 * type, staff exists, isActive, tokenVersion match, valid role, restaurant
 * exists and is accessible (status + contract validity).
 */
async function authenticateStaff(token?: string | null) {
  const payload = await verifyToken<StaffTokenPayload>(token);
  if (!payload || payload.type !== "staff") return null;

  const staff = await db.staff.findUnique({
    where: { id: payload.sub },
    include: {
      restaurant: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          isActive: true,
          contractStartDate: true,
          contractExpiryDate: true,
        },
      },
    },
  });
  if (!staff || !staff.isActive) return null;
  if ((payload.ver ?? 0) !== staff.tokenVersion) return null;

  const roles: StaffRole[] = ["OWNER", "MANAGER", "CASHIER", "KITCHEN"];
  const role: StaffRole = roles.includes(staff.role as StaffRole)
    ? (staff.role as StaffRole)
    : roles.includes(payload.role as StaffRole)
      ? (payload.role as StaffRole)
      : "CASHIER";

  const derived: DerivedRestaurantStatus = deriveRestaurantStatus(staff.restaurant);
  if (!isRestaurantAccessible(derived)) return null;

  return { staff, role, restaurantId: staff.restaurantId, derived, token: token ?? null };
}

/** Join a staff socket to its tenant-scoped rooms (ISSUE 1). */
async function joinStaffRooms(
  socket: Socket,
  auth: NonNullable<Awaited<ReturnType<typeof authenticateStaff>>>,
) {
  const data = socket.data as SocketAuth;
  const rooms: string[] = [REALTIME.staff(auth.restaurantId)];
  if (auth.role === "OWNER") rooms.push(REALTIME.owners(auth.restaurantId));
  if (["KITCHEN", "MANAGER", "OWNER"].includes(auth.role)) rooms.push(REALTIME.kds(auth.restaurantId));
  for (const room of rooms) {
    await socket.join(room);
    data.rooms.add(room);
  }
  return rooms;
}

/** Start periodic revalidation so revoked access stops events (ISSUE 6). */
function startRevalidation(
  socket: Socket,
  auth: NonNullable<Awaited<ReturnType<typeof authenticateStaff>>>,
) {
  const data = socket.data as SocketAuth;
  stopRevalidation(socket);
  data.revalidateTimer = setInterval(async () => {
    try {
      const fresh = await authenticateStaff(auth.token);
      if (!fresh) {
        socket.emit("session:revoked", { reason: "Access revoked; please sign in again." });
        for (const room of data.rooms) await socket.leave(room);
        data.rooms.clear();
        socket.disconnect(true);
      }
    } catch {
      // A transient DB error should not drop a live socket; the next tick retries.
    }
  }, REVALIDATE_MS);
}

function stopRevalidation(socket: Socket) {
  const data = socket.data as SocketAuth;
  if (data.revalidateTimer) {
    clearInterval(data.revalidateTimer);
    data.revalidateTimer = undefined;
  }
}

const httpServer = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    if (request.method === "GET" && url.pathname === "/health") {
      return sendJson(response, 200, {
        ok: true,
        service: "smart-restaurant-os-realtime",
        connections: io.engine.clientsCount,
        at: new Date().toISOString(),
      });
    }
    if (request.method === "POST" && url.pathname === "/internal/emit") {
      if (!keyMatches(request.headers["x-internal-key"] as string | undefined)) {
        return sendJson(response, 401, { error: "Invalid internal key" });
      }
      const body = JSON.parse(await readBody(request)) as {
        rooms?: unknown;
        event?: unknown;
        data?: unknown;
      };
      const rooms = Array.isArray(body.rooms)
        ? body.rooms.filter((room): room is string => typeof room === "string" && room.length > 0)
        : [];
      if (typeof body.event !== "string" || !body.event || rooms.length === 0) {
        return sendJson(response, 422, { error: "rooms and event are required" });
      }
      // Validate room names + event names against explicit allowlists (ISSUE 5).
      const badRooms = rooms.filter((room) => !ROOM_PATTERN.test(room));
      if (badRooms.length > 0) {
        return sendJson(response, 422, { error: `Invalid room names: ${badRooms.join(", ")}` });
      }
      if (!ALLOWED_EVENTS.has(body.event)) {
        return sendJson(response, 422, { error: `Event not allowed: ${body.event}` });
      }
      for (const room of rooms) io.to(room).emit(body.event, body.data ?? null);
      return sendJson(response, 200, { ok: true, rooms: rooms.length });
    }
    return sendJson(response, 404, { error: "Not found" });
  } catch (error) {
    return sendJson(response, 500, {
      error: error instanceof Error ? error.message : "Realtime server error",
    });
  }
});

const io = new Server(httpServer, {
  cors: {
    origin: ORIGINS,
    methods: ["GET", "POST"],
  },
  transports: ["websocket", "polling"],
});

io.on("connection", (socket) => {
  socket.data = {
    staffId: null,
    role: null,
    restaurantId: null,
    token: null,
    rooms: new Set<string>(),
  } as SocketAuth;

  // Staff join: database-backed auth, tenant-scoped rooms (ISSUE 1, 2, 6).
  socket.on(
    "join:staff",
    async (
      payload: { token?: string } | undefined,
      ack?: (result: { ok: boolean; role?: string; rooms?: string[]; error?: string }) => void,
    ) => {
      try {
        const token =
          payload?.token ??
          (typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : undefined);
        const auth = await authenticateStaff(token);
        if (!auth) {
          // Reject and clear any previously joined rooms.
          const data = socket.data as SocketAuth;
          for (const room of data.rooms) await socket.leave(room);
          data.rooms.clear();
          stopRevalidation(socket);
          ack?.({ ok: false, error: "Unauthorized" });
          return;
        }
        const data = socket.data as SocketAuth;
        data.staffId = auth.staff.id;
        data.role = auth.role;
        data.restaurantId = auth.restaurantId;
        data.token = token ?? null;
        const rooms = await joinStaffRooms(socket, auth);
        startRevalidation(socket, auth);
        ack?.({ ok: true, role: auth.role, rooms });
      } catch {
        ack?.({ ok: false, error: "Unauthorized" });
      }
    },
  );

  // Guest order tracking: separate room, minimal customer-facing data (ISSUE 4).
  socket.on(
    "track:order",
    async (
      payload: { orderId?: string; token?: string } | undefined,
      ack?: (result: { ok: boolean; error?: string }) => void,
    ) => {
      try {
        if (!payload?.orderId || !payload.token) {
          ack?.({ ok: false, error: "orderId and token are required" });
          return;
        }
        const verified = await verifyToken<TrackTokenPayload>(payload.token);
        if (!verified || verified.type !== "track" || verified.oid !== payload.orderId) {
          ack?.({ ok: false, error: "Unauthorized" });
          return;
        }
        // Verify the order exists and its restaurant is accessible (ownership).
        const order = await db.order.findUnique({
          where: { id: payload.orderId },
          select: {
            id: true,
            restaurantId: true,
            restaurant: {
              select: { status: true, isActive: true, contractExpiryDate: true },
            },
          },
        });
        if (!order) {
          ack?.({ ok: false, error: "Order not found" });
          return;
        }
        const derived = deriveRestaurantStatus(order.restaurant);
        if (!isRestaurantAccessible(derived)) {
          ack?.({ ok: false, error: "Restaurant unavailable" });
          return;
        }
        const room = REALTIME.track(order.restaurantId, order.id);
        await socket.join(room);
        (socket.data as SocketAuth).rooms.add(room);
        ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, error: "Unauthorized" });
      }
    },
  );

  // KDS offline-queue flush proxy (role-checked against the verified staff).
  socket.on(
    "kds:flush",
    async (
      payload: { actions?: unknown[] } | undefined,
      ack?: (result: Record<string, unknown>) => void,
    ) => {
      try {
        const data = socket.data as SocketAuth;
        if (!data.staffId || !["KITCHEN", "MANAGER", "OWNER"].includes(data.role ?? "")) {
          ack?.({ ok: false, error: "Unauthorized", httpStatus: 401 });
          return;
        }
        if (!Array.isArray(payload?.actions)) {
          ack?.({ ok: false, error: "actions must be an array", httpStatus: 422 });
          return;
        }
        const response = await fetch(`${APP_URL}/api/kds/sync`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${data.token ?? ""}`,
          },
          body: JSON.stringify({ actions: payload.actions.slice(0, 100) }),
          signal: AbortSignal.timeout(20_000),
        });
        let body: Record<string, unknown>;
        try {
          body = (await response.json()) as Record<string, unknown>;
        } catch {
          body = { error: "Order API returned an invalid response" };
        }
        ack?.({ ok: response.ok, httpStatus: response.status, ...body });
      } catch (error) {
        console.error("[realtime] kds:flush failed", error);
        ack?.({
          ok: false,
          error: "Could not reach the order service. Your queue is still safe on this tablet.",
        });
      }
    },
  );

  socket.on("disconnect", () => {
    stopRevalidation(socket);
  });
});

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`[realtime] Socket.io listening on http://0.0.0.0:${PORT}`);
  console.log(`[realtime] CORS origins: ${ORIGINS.join(", ")}`);
  console.log(`[realtime] Staff revalidation every ${REVALIDATE_SECONDS}s`);
});

function shutdown(signal: string) {
  console.log(`[realtime] ${signal} received, shutting down`);
  void io.close(() => {
    httpServer.close(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 5_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));