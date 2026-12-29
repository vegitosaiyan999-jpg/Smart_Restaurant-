/**
 * Automated security tests for the tenant-scoped Socket.IO realtime system.
 *
 * Covers: unauthorized sockets, inactive staff, tokenVersion mismatch,
 * inaccessible restaurants (suspended / expired), tenant room isolation,
 * guest-tracking separation, and the internal-emit room/event allowlist.
 *
 * Spins up its own realtime server on a private port and creates (then removes)
 * non-destructive fixtures. Run with: npx tsx scripts/realtime-security-test.ts
 */
import "dotenv/config";
import { spawn, type ChildProcess } from "node:child_process";
import { io, type Socket } from "socket.io-client";
import { PrismaClient } from "@prisma/client";
import { signStaffJwt, signTrackToken } from "../lib/jwt";
import { REALTIME } from "../lib/realtime";

const db = new PrismaClient();
const PORT = 3101;
const BASE = `http://localhost:${PORT}`;

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name}${detail ? `  (${detail})` : ""}`);
  }
}

const created = { restaurants: [] as string[], staff: [] as string[], orders: [] as string[] };

async function connect(): Promise<Socket> {
  const socket = io(BASE, { transports: ["websocket"], reconnection: false });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("connect timeout")), 10_000);
    socket.on("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.on("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return socket;
}

function join(socket: Socket, token?: string) {
  return socket.emitWithAck("join:staff", { token }) as Promise<{ ok: boolean; role?: string }>;
}

function waitForEvent(socket: Socket, event: string, ms = 3000) {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve(false);
    }, ms);
    const handler = () => {
      clearTimeout(timer);
      resolve(true);
    };
    socket.on(event, handler);
  });
}

async function waitForHealth(child: ChildProcess) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    if (child.exitCode !== null) return false;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function main() {
  // ---- Fixtures (non-destructive; removed at the end) ----
  const future = new Date(Date.now() + 90 * 86_400_000);
  const past = new Date(Date.now() - 10 * 86_400_000);

  const ridA = (await db.restaurant.create({ data: { slug: `sec-a-${Date.now()}`, name: "Sec A", address: "A", phone: "1", contractExpiryDate: future } })).id;
  const ridB = (await db.restaurant.create({ data: { slug: `sec-b-${Date.now()}`, name: "Sec B", address: "B", phone: "2", contractExpiryDate: future } })).id;
  const ridS = (await db.restaurant.create({ data: { slug: `sec-s-${Date.now()}`, name: "Sec S", address: "S", phone: "3", status: "SUSPENDED", contractExpiryDate: future } })).id;
  const ridE = (await db.restaurant.create({ data: { slug: `sec-e-${Date.now()}`, name: "Sec E", address: "E", phone: "4", contractExpiryDate: past } })).id;
  created.restaurants.push(ridA, ridB, ridS, ridE);

  const staffA = await db.staff.create({ data: { restaurantId: ridA, name: "A Owner", email: `a-${Date.now()}@t.test`, passwordHash: "x", role: "OWNER", isActive: true, tokenVersion: 0 } });
  const staffInactive = await db.staff.create({ data: { restaurantId: ridA, name: "A Inactive", email: `ai-${Date.now()}@t.test`, passwordHash: "x", role: "KITCHEN", isActive: false, tokenVersion: 0 } });
  const staffVer = await db.staff.create({ data: { restaurantId: ridA, name: "A Ver", email: `av-${Date.now()}@t.test`, passwordHash: "x", role: "MANAGER", isActive: true, tokenVersion: 3 } });
  const staffS = await db.staff.create({ data: { restaurantId: ridS, name: "S Staff", email: `s-${Date.now()}@t.test`, passwordHash: "x", role: "OWNER", isActive: true, tokenVersion: 0 } });
  const staffE = await db.staff.create({ data: { restaurantId: ridE, name: "E Staff", email: `e-${Date.now()}@t.test`, passwordHash: "x", role: "OWNER", isActive: true, tokenVersion: 0 } });
  const staffB = await db.staff.create({ data: { restaurantId: ridB, name: "B Owner", email: `b-${Date.now()}@t.test`, passwordHash: "x", role: "OWNER", isActive: true, tokenVersion: 0 } });
  created.staff.push(staffA.id, staffInactive.id, staffVer.id, staffS.id, staffE.id, staffB.id);

  const orderA = await db.order.create({ data: { restaurantId: ridA, orderNumber: 9001, orderType: "DINE_IN", subtotal: 100, taxRatePercent: 5, taxAmount: 5, total: 105, currency: "INR" } });
  created.orders.push(orderA.id);

  // ---- Start the realtime server on a private port ----
  const child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/realtime.ts"], {
    cwd: process.cwd(),
    env: { ...process.env, REALTIME_PORT: String(PORT) },
    stdio: "ignore",
  });
  const up = await waitForHealth(child);
  check("realtime server starts", up);
  if (!up) {
    child.kill();
    await cleanup();
    process.exitCode = 1;
    return;
  }

  // 1. Unauthorized socket (invalid JWT).
  {
    const s = await connect();
    const ack = await join(s, "not-a-valid-jwt");
    check("unauthorized socket rejected", ack?.ok === false);
    s.disconnect();
  }

  // 2. Valid staff joins tenant rooms.
  {
    const s = await connect();
    const token = await signStaffJwt({ id: staffA.id, role: "OWNER", restaurantId: ridA, name: "A Owner", email: "a@t.test", tokenVersion: 0 });
    const ack = await join(s, token);
    check("valid staff accepted", ack?.ok === true && ack?.role === "OWNER", JSON.stringify(ack));
    s.disconnect();
  }

  // 3. Inactive staff rejected.
  {
    const s = await connect();
    const token = await signStaffJwt({ id: staffInactive.id, role: "KITCHEN", restaurantId: ridA, name: "A Inactive", email: "ai@t.test", tokenVersion: 0 });
    const ack = await join(s, token);
    check("inactive staff rejected", ack?.ok === false);
    s.disconnect();
  }

  // 4. tokenVersion mismatch rejected.
  {
    const s = await connect();
    const token = await signStaffJwt({ id: staffVer.id, role: "MANAGER", restaurantId: ridA, name: "A Ver", email: "av@t.test", tokenVersion: 0 });
    const ack = await join(s, token);
    check("tokenVersion mismatch rejected", ack?.ok === false);
    s.disconnect();
  }

  // 5. Suspended restaurant rejected.
  {
    const s = await connect();
    const token = await signStaffJwt({ id: staffS.id, role: "OWNER", restaurantId: ridS, name: "S Staff", email: "s@t.test", tokenVersion: 0 });
    const ack = await join(s, token);
    check("suspended restaurant rejected", ack?.ok === false);
    s.disconnect();
  }

  // 6. Expired contract rejected.
  {
    const s = await connect();
    const token = await signStaffJwt({ id: staffE.id, role: "OWNER", restaurantId: ridE, name: "E Staff", email: "e@t.test", tokenVersion: 0 });
    const ack = await join(s, token);
    check("expired contract rejected", ack?.ok === false);
    s.disconnect();
  }

  // 7. Tenant room isolation: staff A receives A-room event; staff B does not.
  {
    const sA = await connect();
    const sB = await connect();
    const tokA = await signStaffJwt({ id: staffA.id, role: "OWNER", restaurantId: ridA, name: "A", email: "a@t.test", tokenVersion: 0 });
    const tokB = await signStaffJwt({ id: staffB.id, role: "OWNER", restaurantId: ridB, name: "B", email: "b@t.test", tokenVersion: 0 });
    await join(sA, tokA);
    await join(sB, tokB);
    const recvA = waitForEvent(sA, "order:status");
    const recvB = waitForEvent(sB, "order:status");
    await fetch(`${BASE}/internal/emit`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_API_KEY ?? "" },
      body: JSON.stringify({ rooms: [REALTIME.staff(ridA)], event: "order:status", data: { orderId: orderA.id } }),
    });
    const [aGot, bGot] = await Promise.all([recvA, recvB]);
    check("tenant A socket receives A-room event", aGot === true);
    check("tenant B socket does NOT receive A-room event", bGot === false);
    sA.disconnect();
    sB.disconnect();
  }

  // 8. Guest tracking joins its own tenant track room.
  {
    const s = await connect();
    const trackToken = await signTrackToken(orderA.id);
    const ack = (await s.emitWithAck("track:order", { orderId: orderA.id, token: trackToken })) as { ok: boolean };
    check("guest track token accepted", ack?.ok === true);
    // A guest track token must NOT authorize a staff join.
    const staffAck = await join(s, trackToken);
    check("track token rejected for staff join", staffAck?.ok === false);
    s.disconnect();
  }

  // 9. Internal emit allowlist: bad room rejected, good room accepted.
  {
    const bad = await fetch(`${BASE}/internal/emit`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_API_KEY ?? "" },
      body: JSON.stringify({ rooms: ["globalStaff"], event: "order:status", data: {} }),
    });
    check("internal emit rejects non-tenant room", bad.status === 422, `status ${bad.status}`);
    const badEvent = await fetch(`${BASE}/internal/emit`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_API_KEY ?? "" },
      body: JSON.stringify({ rooms: [REALTIME.staff(ridA)], event: "made:up:event", data: {} }),
    });
    check("internal emit rejects unknown event", badEvent.status === 422, `status ${badEvent.status}`);
    const good = await fetch(`${BASE}/internal/emit`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_API_KEY ?? "" },
      body: JSON.stringify({ rooms: [REALTIME.staff(ridA)], event: "order:status", data: {} }),
    });
    check("internal emit accepts tenant room + allowed event", good.status === 200, `status ${good.status}`);
    const noKey = await fetch(`${BASE}/internal/emit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rooms: [REALTIME.staff(ridA)], event: "order:status", data: {} }),
    });
    check("internal emit requires internal key", noKey.status === 401, `status ${noKey.status}`);
  }

  child.kill();
  await cleanup();

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
}

async function cleanup() {
  await db.order.deleteMany({ where: { id: { in: created.orders } } });
  await db.staff.deleteMany({ where: { id: { in: created.staff } } });
  await db.restaurant.deleteMany({ where: { id: { in: created.restaurants } } });
  await db.$disconnect();
}

main().catch(async (err) => {
  console.error("realtime security test crashed:", err);
  await cleanup();
  process.exitCode = 1;
});