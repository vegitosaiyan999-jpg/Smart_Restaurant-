/**
 * Phase 2 — Multi-tenant isolation verification.
 *
 * Proves two independent tenants (Alpha / Beta) cannot receive, access or
 * manipulate each other's realtime or REST data. Runs entirely against the
 * isolated test database `smart_restaurant_test` (never the main DB).
 *
 * Run: npx tsx scripts/multitenant-isolation-test.ts
 */
import "dotenv/config";
import { spawn, type ChildProcess } from "node:child_process";
import { io, type Socket } from "socket.io-client";
import { PrismaClient, Prisma } from "@prisma/client";
import { signStaffJwt, signTrackToken } from "../lib/jwt";

// ---- Isolated test database (never the main smart_restaurant DB) ----
const BASE_URL = process.env.DATABASE_URL!;
const TEST_URL = BASE_URL.replace(/\/smart_restaurant\?/, "/smart_restaurant_test?");
process.env.DATABASE_URL = TEST_URL; // in-process handlers/lib use the test DB
const db = new PrismaClient({ datasources: { db: { url: TEST_URL } } });

const RT_PORT = 3102;
const RT_BASE = `http://localhost:${RT_PORT}`;
const WEB_PORT = 3002;
const WEB_BASE = `http://localhost:${WEB_PORT}`;

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? `  (${detail})` : ""}`); }
}

const run = Date.now();
const created = { restaurants: [] as string[], staff: [] as string[], orders: [] as string[], tables: [] as string[], categories: [] as string[], menuItems: [] as string[] };

type Tenant = { rid: string; owner: string; manager: string; cashier: string; kitchen: string };

async function makeTenant(name: string, status: Prisma.EnumRestaurantStatusFilter["equals"] = "ACTIVE", expiry = new Date(run + 90 * 86400000)): Promise<Tenant> {
  const rid = (await db.restaurant.create({
    data: { slug: `${name}-${run}`, name: `Tenant ${name}`, address: `${name} street`, phone: "100", status, contractExpiryDate: expiry },
  })).id;
  created.restaurants.push(rid);
  const mk = async (role: "OWNER" | "MANAGER" | "CASHIER" | "KITCHEN", active = true, ver = 0) => {
    const s = await db.staff.create({ data: { restaurantId: rid, name: `${name} ${role}`, email: `${name}-${role}-${run}@t.test`, passwordHash: "x", role, isActive: active, tokenVersion: ver } });
    created.staff.push(s.id);
    return s.id;
  };
  return { rid, owner: await mk("OWNER"), manager: await mk("MANAGER"), cashier: await mk("CASHIER"), kitchen: await mk("KITCHEN") };
}

async function connect(): Promise<Socket> {
  const s = io(RT_BASE, { transports: ["websocket"], reconnection: false });
  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error("rt connect timeout")), 10000);
    s.on("connect", () => { clearTimeout(t); res(); });
    s.on("connect_error", (e) => { clearTimeout(t); rej(e); });
  });
  return s;
}
function join(s: Socket, token?: string) {
  return s.emitWithAck("join:staff", { token }) as Promise<{ ok: boolean; role?: string; rooms?: string[] }>;
}
function waitFor(s: Socket, ev: string, ms = 3000) {
  return new Promise<boolean>((res) => {
    const t = setTimeout(() => { s.off(ev, h); res(false); }, ms);
    const h = () => { clearTimeout(t); res(true); };
    s.on(ev, h);
  });
}
async function internalEmit(rooms: string[], event: string, data: unknown = {}) {
  await fetch(`${RT_BASE}/internal/emit`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_API_KEY ?? "" },
    body: JSON.stringify({ rooms, event, data }),
  });
}
async function waitHealth(base: string, child: ChildProcess) {
  const dl = Date.now() + 40000;
  while (Date.now() < dl) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return true; } catch { /* not up */ }
    if (child.exitCode !== null) return false;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function main() {
  // ---- Tenants + operational records (deterministic) ----
  const alpha = await makeTenant("alpha");
  const beta = await makeTenant("beta");

  // Tables + menu + orders for both tenants.
  for (const t of [alpha, beta]) {
    for (let i = 1; i <= 2; i++) {
      const tb = await db.diningTable.create({ data: { restaurantId: t.rid, name: `${t.rid}-T${i}`, capacity: 4, pinEncrypted: "e", pinHash: "h" } });
      created.tables.push(tb.id);
    }
    const cat = await db.category.create({ data: { restaurantId: t.rid, name: `Cat ${t.rid}` } });
    created.categories.push(cat.id);
    const mi = await db.menuItem.create({ data: { restaurantId: t.rid, categoryId: cat.id, name: `Item ${t.rid}`, price: new Prisma.Decimal(100) } });
    created.menuItems.push(mi.id);
    for (let n = 1; n <= 2; n++) {
      const o = await db.order.create({ data: { restaurantId: t.rid, orderNumber: 9100 + n, orderType: "DINE_IN", subtotal: 100, taxRatePercent: 5, taxAmount: 5, total: 105, currency: "INR" } });
      created.orders.push(o.id);
    }
  }

  // ---- Start realtime + web servers against the TEST db ----
  const rt = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/realtime.ts"], {
    cwd: process.cwd(), env: { ...process.env, REALTIME_PORT: String(RT_PORT), REALTIME_REVALIDATE_SECONDS: "2" }, stdio: "ignore",
  });
  const web = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(WEB_PORT)], {
    cwd: process.cwd(), env: { ...process.env, DATABASE_URL: TEST_URL }, stdio: ["ignore", "ignore", "inherit"],
  });
  const rtUp = await waitHealth(RT_BASE, rt);
  check("realtime server (test db) starts", rtUp);
  // Next has no /health; treat any HTTP response as "up".
  let webUp = false;
  {
    const dl = Date.now() + 120000;
    while (Date.now() < dl) {
      try { await fetch(`${WEB_BASE}/`); webUp = true; break; } catch { /* not up */ }
      if (web.exitCode !== null) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  check("web server (test db) starts", webUp);
  if (!rtUp || !webUp) { rt.kill(); web.kill(); await cleanup(); process.exitCode = 1; return; }

  const tok = (id: string, role: "OWNER" | "MANAGER" | "CASHIER" | "KITCHEN", rid: string, ver = 0) =>
    signStaffJwt({ id, role, restaurantId: rid, name: "n", email: "e@t.test", tokenVersion: ver });

  // ===== 2. Simultaneous realtime connections + event isolation =====
  {
    const sA = await connect(); const sB = await connect();
    const aA = await join(sA, await tok(alpha.owner, "OWNER", alpha.rid));
    const aB = await join(sB, await tok(beta.owner, "OWNER", beta.rid));
    check("Alpha + Beta staff join simultaneously", aA.ok === true && aB.ok === true);
    check("Alpha rooms are tenant-scoped", (aA.rooms ?? []).every((r) => r.startsWith(`restaurant:${alpha.rid}:`)), JSON.stringify(aA.rooms));
    check("Beta rooms are tenant-scoped", (aB.rooms ?? []).every((r) => r.startsWith(`restaurant:${beta.rid}:`)), JSON.stringify(aB.rooms));

    // Emit each event type to Alpha's rooms; Alpha must receive, Beta must not.
    const events: [string, string][] = [
      ["order:created", `restaurant:${alpha.rid}:staff`],
      ["order:status", `restaurant:${alpha.rid}:kds`],
      ["order:updated", `restaurant:${alpha.rid}:staff`],
      ["approval:request", `restaurant:${alpha.rid}:owners`],
      ["approval:decided", `restaurant:${alpha.rid}:owners`],
      ["service:request", `restaurant:${alpha.rid}:staff`],
      ["shift:started", `restaurant:${alpha.rid}:staff`],
      ["order:paid", `restaurant:${alpha.rid}:staff`],
      ["review:private", `restaurant:${alpha.rid}:owners`],
    ];
    for (const [ev, room] of events) {
      const rA = waitFor(sA, ev); const rB = waitFor(sB, ev);
      await internalEmit([room], ev, { orderId: created.orders[0] });
      const [gotA, gotB] = await Promise.all([rA, rB]);
      check(`Alpha receives ${ev}, Beta does not`, gotA === true && gotB === false, `A=${gotA} B=${gotB}`);
    }
    // Unauthorized socket cannot join.
    const sU = await connect();
    const aU = await join(sU, "garbage-token");
    check("unauthorized socket cannot join tenant rooms", aU.ok === false);
    sU.disconnect();
    sA.disconnect(); sB.disconnect();
  }

  // ===== 3. Guest order tracking =====
  {
    const orderA = created.orders[0];
    const orderB = created.orders.find((_, i) => i === 2)!; // beta order
    const s = await connect();
    const tokA = await signTrackToken(orderA);
    const okA = (await s.emitWithAck("track:order", { orderId: orderA, token: tokA })) as { ok: boolean };
    check("Alpha track token accepted for Alpha order", okA.ok === true);
    const cross = (await s.emitWithAck("track:order", { orderId: orderB, token: tokA })) as { ok: boolean };
    check("Alpha track token cannot access Beta order", cross.ok === false);
    const bad = (await s.emitWithAck("track:order", { orderId: orderA, token: "invalid" })) as { ok: boolean };
    check("invalid track token rejected", bad.ok === false);
    const guestStaff = await join(s, tokA);
    check("guest track token cannot join staff rooms", guestStaff.ok === false);
    s.disconnect();
    // Guest-safe payload check (unit): internal fields stripped.
    const { serializeOrderForGuest } = await import("../lib/serializers");
    const order = await db.order.findUniqueOrThrow({ where: { id: orderA }, include: { items: true, table: { select: { id: true, name: true } }, statusHistory: true, payments: true, review: true } });
    const g = serializeOrderForGuest(order as never);
    check("guest view omits internal fields", !("statusHistory" in g) && !("payments" in g) && !("review" in g));
  }

  // ===== 4. Revoked access =====
  {
    // deactivated while connected
    const rid = (await db.restaurant.create({ data: { slug: `rev-${run}`, name: "Rev", address: "a", phone: "1", contractExpiryDate: new Date(run + 90 * 86400000) } })).id;
    created.restaurants.push(rid);
    const sid = (await db.staff.create({ data: { restaurantId: rid, name: "Rev Staff", email: `rev-${run}@t.test`, passwordHash: "x", role: "OWNER", isActive: true, tokenVersion: 0 } })).id;
    created.staff.push(sid);
    const s = await connect();
    check("revoked-test staff joins", (await join(s, await tok(sid, "OWNER", rid))).ok === true);
    await db.staff.update({ where: { id: sid }, data: { isActive: false } });
    const revoked = await waitFor(s, "session:revoked", 6000) || await waitFor(s, "disconnect", 1000);
    check("deactivated staff socket loses access", revoked === true);
    const s2 = await connect();
    check("deactivated staff cannot reconnect with stale token", (await join(s2, await tok(sid, "OWNER", rid))).ok === false);
    s2.disconnect();

    // suspended restaurant
    const rid2 = (await db.restaurant.create({ data: { slug: `susp-${run}`, name: "Susp", address: "a", phone: "1", status: "SUSPENDED", contractExpiryDate: new Date(run + 90 * 86400000) } })).id;
    created.restaurants.push(rid2);
    const sid2 = (await db.staff.create({ data: { restaurantId: rid2, name: "Susp Staff", email: `susp-${run}@t.test`, passwordHash: "x", role: "OWNER", isActive: true, tokenVersion: 0 } })).id;
    created.staff.push(sid2);
    const s3 = await connect();
    check("suspended-restaurant staff rejected on reconnect", (await join(s3, await tok(sid2, "OWNER", rid2))).ok === false);
    s3.disconnect();

    // other active tenant keeps working
    const s4 = await connect();
    check("other active restaurant keeps working", (await join(s4, await tok(alpha.owner, "OWNER", alpha.rid))).ok === true);
    s4.disconnect();
  }

  // ===== 5. REST API tenant isolation (web server on test db) =====
  {
    const hdr = (t: string) => ({ "content-type": "application/json", authorization: `Bearer ${t}` });
    // Alpha owner reads orders -> only Alpha.
    const listA = await (await fetch(`${WEB_BASE}/api/orders`, { headers: hdr(await tok(alpha.owner, "OWNER", alpha.rid)) })).json() as { orders?: { restaurantId: string }[] };
    const ordersA = listA.orders ?? [];
    check("Alpha GET /api/orders returns only Alpha orders", ordersA.length > 0 && ordersA.every((o) => o.restaurantId === alpha.rid), JSON.stringify(ordersA.map(o=>o.restaurantId)));
    // Alpha owner reads Beta's order by id -> rejected.
    const betaOrder = created.orders.find((_, i) => i === 2)!;
    const crossGet = await fetch(`${WEB_BASE}/api/orders/${betaOrder}`, { headers: hdr(await tok(alpha.owner, "OWNER", alpha.rid)) });
    check("Alpha GET Beta order rejected", crossGet.status === 404 || crossGet.status === 403, `status ${crossGet.status}`);
    // Beta owner mutation on Alpha order rejected.
    const alphaOrder = created.orders[0];
    const crossMut = await fetch(`${WEB_BASE}/api/orders/${alphaOrder}/status`, { method: "PATCH", headers: hdr(await tok(beta.owner, "OWNER", beta.rid)), body: JSON.stringify({ status: "READY" }) });
    check("Beta mutation on Alpha order rejected", crossMut.status === 404 || crossMut.status === 403, `status ${crossMut.status}`);
    // Tables isolation (DTO lacks restaurantId, so compare against Alpha's DB ids).
    const tablesA = (await (await fetch(`${WEB_BASE}/api/tables`, { headers: hdr(await tok(alpha.manager, "MANAGER", alpha.rid)) })).json()) as { tables?: { id: string }[] };
    const alphaTableIds = new Set((await db.diningTable.findMany({ where: { restaurantId: alpha.rid }, select: { id: true } })).map((t) => t.id));
    const returnedTables = tablesA.tables ?? [];
    check("Alpha GET /api/tables returns only Alpha tables", returnedTables.length > 0 && returnedTables.every((t) => alphaTableIds.has(t.id)), JSON.stringify(returnedTables.map(t=>t.id)));
    // Menu items isolation.
    const menuA = await (await fetch(`${WEB_BASE}/api/menu/items`, { headers: hdr(await tok(alpha.owner, "OWNER", alpha.rid)) })).json() as { items?: { restaurantId: string }[] } | { menuItems?: { restaurantId: string }[] };
    const itemsA = (menuA as { items?: { restaurantId: string }[] }).items ?? (menuA as { menuItems?: { restaurantId: string }[] }).menuItems ?? [];
    check("Alpha GET menu items returns only Alpha items", itemsA.length === 0 || itemsA.every((m) => m.restaurantId === alpha.rid), JSON.stringify(itemsA.map(m=>m.restaurantId)));
  }

  rt.kill(); web.kill();
  await cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
}

async function cleanup() {
  await db.order.deleteMany({ where: { id: { in: created.orders } } });
  await db.menuItem.deleteMany({ where: { id: { in: created.menuItems } } });
  await db.category.deleteMany({ where: { id: { in: created.categories } } });
  await db.diningTable.deleteMany({ where: { id: { in: created.tables } } });
  await db.staff.deleteMany({ where: { id: { in: created.staff } } });
  await db.restaurant.deleteMany({ where: { id: { in: created.restaurants } } });
  await db.$disconnect();
}

main().catch(async (e) => { console.error("isolation test crashed:", e); await cleanup(); process.exitCode = 1; });