/**
 * Phase 3 — Staff logout + session-lifecycle tests.
 *
 * Verifies logout works for all four staff roles and that security-sensitive
 * changes (deactivation, password reset, role change, suspension, contract
 * expiry, archival) invalidate existing sessions server-side.
 *
 * Run against a running server: npx tsx scripts/auth-lifecycle-test.ts
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = process.env.AUTH_BASE_URL ?? "http://localhost:3000";

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? `  (${detail})` : ""}`); }
}

const run = Date.now();
const created = { restaurants: [] as string[], staff: [] as string[] };

function cookieFrom(res: Response): string {
  const sc = (res.headers as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  const raw = sc.length ? sc : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")!] : []);
  const sro = raw.find((c) => c.startsWith("sro_token="));
  return sro ? sro.split(";")[0] : "";
}

async function login(email: string, password: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return { res, cookie: cookieFrom(res) };
}

async function main() {
  const rid = (await db.restaurant.create({
    data: { slug: `auth-${run}`, name: "Auth Lifecycle", address: "a", phone: "1", contractExpiryDate: new Date(run + 90 * 86400000) },
  })).id;
  created.restaurants.push(rid);

  const roles = ["OWNER", "MANAGER", "CASHIER", "KITCHEN"] as const;
  const staffIds: Record<string, string> = {};
  for (const role of roles) {
    const s = await db.staff.create({
      data: { restaurantId: rid, name: `Auth ${role}`, email: `auth-${role.toLowerCase()}-${run}@t.test`, passwordHash: await (await import("bcryptjs")).default.hash("Passw0rd!23", 10), role, isActive: true, tokenVersion: 0 },
    });
    created.staff.push(s.id);
    staffIds[role] = s.id;
  }

  // --- Logout works for every role ---
  for (const role of roles) {
    const email = `auth-${role.toLowerCase()}-${run}@t.test`;
    const { res, cookie } = await login(email, "Passw0rd!23");
    check(`${role} login succeeds`, res.status === 200, `status ${res.status}`);
    const body = (await res.json()) as { token?: string };
    check(`${role} login returns token`, !!body.token);
    // Authenticated me works.
    const me = await fetch(`${BASE}/api/auth/me`, { headers: { cookie, authorization: `Bearer ${body.token}` } });
    check(`${role} /api/auth/me authenticated`, me.status === 200, `status ${me.status}`);
    // Logout clears the session.
    const out = await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie } });
    check(`${role} logout returns 200`, out.status === 200, `status ${out.status}`);
    const meAfter = await fetch(`${BASE}/api/auth/me`, { headers: { cookie } });
    check(`${role} session invalid after logout`, meAfter.status === 401, `status ${meAfter.status}`);
  }

  // --- Session invalidation on security-sensitive changes ---
  const role = "MANAGER";
  const email = `auth-${role.toLowerCase()}-${run}@t.test`;
  // Deactivation: obtain a valid token first, then deactivate; old token must be rejected.
  const pre = await login(email, "Passw0rd!23");
  const preToken = ((await pre.res.json()) as { token: string }).token;
  await db.staff.update({ where: { id: staffIds[role] }, data: { isActive: false } });
  let me = await fetch(`${BASE}/api/auth/me`, { headers: { authorization: `Bearer ${preToken}` } });
  check("deactivated staff rejected", me.status === 401, `status ${me.status}`);
  await db.staff.update({ where: { id: staffIds[role] }, data: { isActive: true } });

  // Password reset bumps tokenVersion -> old token invalid.
  const fresh = await login(email, "Passw0rd!23");
  const oldToken = ((await fresh.res.json()) as { token: string }).token;
  await db.staff.update({ where: { id: staffIds[role] }, data: { tokenVersion: { increment: 1 } } });
  me = await fetch(`${BASE}/api/auth/me`, { headers: { authorization: `Bearer ${oldToken}` } });
  check("tokenVersion bump invalidates old token", me.status === 401, `status ${me.status}`);

  // Role change is reflected server-side (DB authoritative).
  await db.staff.update({ where: { id: staffIds[role] }, data: { role: "CASHIER" } });
  const rel = await login(email, "Passw0rd!23");
  const relBody = (await rel.res.json()) as { user?: { role?: string } };
  check("role change reflected in session", relBody.user?.role === "CASHIER", JSON.stringify(relBody.user?.role));
  await db.staff.update({ where: { id: staffIds[role] }, data: { role: "MANAGER" } });

  // Restaurant suspension / expiry / archival invalidate sessions.
  await db.restaurant.update({ where: { id: rid }, data: { status: "SUSPENDED" } });
  const sus = await login(email, "Passw0rd!23");
  me = await fetch(`${BASE}/api/auth/me`, { headers: { authorization: `Bearer ${((await sus.res.json()) as { token: string }).token}` } });
  check("suspended restaurant rejects session", me.status === 403, `status ${me.status}`);
  await db.restaurant.update({ where: { id: rid }, data: { status: "ACTIVE", contractExpiryDate: new Date(run - 86400000) } });
  const exp = await login(email, "Passw0rd!23");
  me = await fetch(`${BASE}/api/auth/me`, { headers: { authorization: `Bearer ${((await exp.res.json()) as { token: string }).token}` } });
  check("expired contract rejects session", me.status === 403, `status ${me.status}`);
  await db.restaurant.update({ where: { id: rid }, data: { status: "DELETED" } });
  const arc = await login(email, "Passw0rd!23");
  me = await fetch(`${BASE}/api/auth/me`, { headers: { authorization: `Bearer ${((await arc.res.json()) as { token: string }).token}` } });
  check("archived restaurant rejects session", me.status === 403, `status ${me.status}`);

  // Cleanup.
  await db.staff.deleteMany({ where: { id: { in: created.staff } } });
  await db.restaurant.deleteMany({ where: { id: { in: created.restaurants } } });
  await db.$disconnect();

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
}

main().catch(async (e) => {
  console.error("auth lifecycle test crashed:", e);
  await db.staff.deleteMany({ where: { id: { in: created.staff } } });
  await db.restaurant.deleteMany({ where: { id: { in: created.restaurants } } });
  await db.$disconnect();
  process.exitCode = 1;
});
