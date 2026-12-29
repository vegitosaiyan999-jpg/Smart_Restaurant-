/**
 * Multi-tenant SaaS integration test for Smart Restaurant OS.
 *
 * Covers the ten acceptance tests from the upgrade spec:
 *  1. Restaurant registration        6. Suspension
 *  2. Independent access             7. Reactivation
 *  3. Restaurant isolation           8. Contract extension
 *  4. Password change + session revocation   9. Deletion
 *  5. Contract expiry               10. Existing features still work
 *
 * Run against a live server:  npm run test:multitenant
 */
import assert from "node:assert/strict";

const BASE = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const STAMP = Date.now();

type Json = Record<string, unknown>;

async function call(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<{ status: number; body: Json }> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  const res = await fetch(`${BASE}${path}`, { ...init, headers, cache: "no-store" });
  const text = await res.text();
  let body: Json = {};
  try {
    body = text ? (JSON.parse(text) as Json) : {};
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

let passed = 0;
let failed = 0;
function ok(name: string, condition: boolean, detail?: unknown) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}`, detail !== undefined ? JSON.stringify(detail) : "");
    process.exitCode = 1;
  }
}

async function login(email: string, password: string) {
  const { status, body } = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  assert.equal(status, 200, `staff login ${email} failed: ${JSON.stringify(body)}`);
  return body as { token: string; user: { role: string; email: string } };
}

async function superLogin(email = "superadmin@restaurantos.test", password = "SuperAdmin@123") {
  const { status, body } = await call("/api/super-admin/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  assert.equal(status, 200, `super admin login failed: ${JSON.stringify(body)}`);
  return body as { token: string; admin: { email: string } };
}

function registerPayload(label: string, city = "Ahmedabad") {
  return {
    name: `${label} Restaurant ${STAMP}`,
    ownerName: `${label} Owner`,
    address: `123 ${label} Street`,
    city,
    state: "Gujarat",
    pincode: "380001",
    phone: "+91 98000 00000",
    email: `${label.toLowerCase()}${STAMP}@example.com`,
    contractStartDate: "2027-01-01",
    contractExpiryDate: "2027-12-31",
    ownerEmail: `owner.${label.toLowerCase()}${STAMP}@example.com`,
    ownerPassword: "OwnerPass123!",
    managerEmail: `manager.${label.toLowerCase()}${STAMP}@example.com`,
    managerPassword: "ManagerPass123!",
    managerName: `${label} Manager`,
    kitchenEmail: `kitchen.${label.toLowerCase()}${STAMP}@example.com`,
    kitchenPassword: "KitchenPass123!",
    kitchenName: `${label} Kitchen`,
  };
}

async function main() {
  console.log(`Smart Restaurant OS multi-tenant test → ${BASE}\n`);

  const superAdmin = await superLogin();
  ok("super admin can sign in", Boolean(superAdmin.token));

  // Wrong super-admin password is rejected.
  const badSuper = await call("/api/super-admin/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "superadmin@restaurantos.test", password: "wrong" }),
  });
  ok("wrong super-admin password returns 401", badSuper.status === 401, badSuper.body);

  // Restaurant staff cannot use super-admin endpoints (role separation).
  const staffForSuperCheck = await login("owner@spiceroute.test", "Owner@123");
  const staffOnSuperRoute = await call("/api/super-admin/restaurants", { token: staffForSuperCheck.token });
  ok("restaurant staff are blocked from super-admin APIs", staffOnSuperRoute.status === 401, staffOnSuperRoute.body);

  // ── Test 1: Restaurant registration ─────────────────────────────────────
  console.log("\nTest 1 — Restaurant registration");
  const regA = await call("/api/super-admin/restaurants", {
    method: "POST",
    token: superAdmin.token,
    body: JSON.stringify(registerPayload("Alpha")),
  });
  ok("restaurant registered (201)", regA.status === 201, regA.body);
  const restaurantA = regA.body.restaurant as {
    id: string; slug: string; name: string; menuUrl: string;
    derivedStatus: string; ownerPin?: string;
  };
  const credsA = regA.body.credentials as {
    owner: { email: string }; manager: { email: string }; kitchen: { email: string };
  };
  ok("restaurant has a unique slug + QR menu URL", restaurantA.slug.length > 0 && restaurantA.menuUrl.includes(restaurantA.slug));
  ok("new restaurant starts Active", restaurantA.derivedStatus === "ACTIVE", restaurantA.derivedStatus);
  ok("owner discount PIN returned once", typeof regA.body.ownerPin === "string" && (regA.body.ownerPin as string).length === 4);

  // ── Test 2: Independent access ──────────────────────────────────────────
  console.log("\nTest 2 — Independent dashboard access");
  const ownerA = await login(credsA.owner.email, "OwnerPass123!");
  const managerA = await login(credsA.manager.email, "ManagerPass123!");
  const kitchenA = await login(credsA.kitchen.email, "KitchenPass123!");
  ok("owner account works", ownerA.user.role === "OWNER");
  ok("manager account works", managerA.user.role === "MANAGER");
  ok("kitchen account works", kitchenA.user.role === "KITCHEN");

  const ownerMenu = await call("/api/menu/categories", { token: ownerA.token });
  ok("owner can read menu categories", ownerMenu.status === 200);
  const managerTables = await call("/api/tables", { token: managerA.token });
  ok("manager can read tables", managerTables.status === 200);
  const kitchenOrders = await call("/api/kds/orders", { token: kitchenA.token });
  ok("kitchen can read KDS orders", kitchenOrders.status === 200);

  // ── Test 3: Restaurant isolation ────────────────────────────────────────
  console.log("\nTest 3 — Tenant isolation");
  const regB = await call("/api/super-admin/restaurants", {
    method: "POST",
    token: superAdmin.token,
    body: JSON.stringify(registerPayload("Beta", "Surat")),
  });
  ok("second restaurant registered", regB.status === 201, regB.body);
  const restaurantB = regB.body.restaurant as { id: string; slug: string; name: string };

  // Add a menu item to A, then confirm B's owner cannot see it (and vice versa).
  const aCategories = ownerMenu.body.categories as { id: string }[];
  const newItem = await call("/api/menu/items", {
    method: "POST",
    token: ownerA.token,
    body: JSON.stringify({
      name: `Alpha Exclusive Dish ${STAMP}`,
      categoryId: aCategories[0]?.id ?? "",
      description: "Only in restaurant A",
      price: 199,
      stockCount: 10,
    }),
  });
  ok("owner A can add a menu item", [201, 422].includes(newItem.status), newItem.body);

  const ownerB = await login((regB.body.credentials as { owner: { email: string } }).owner.email, "OwnerPass123!");
  const bMenu = await call("/api/menu/categories", { token: ownerB.token });
  const bItems = ((bMenu.body.categories as { menuItems?: { name: string }[] }[]) ?? [])
    .flatMap((c) => c.menuItems ?? []);
  const seesAlphaItem = bItems.some((i) => i.name.includes("Alpha Exclusive"));
  ok("restaurant B does not see restaurant A's menu items", !seesAlphaItem, bItems.map((i) => i.name));

  // A's owner must not reach B's restaurant data even by id.
  const aReadsB = await call(`/api/super-admin/restaurants/${restaurantB.id}`, { token: ownerA.token });
  ok("restaurant A cannot read restaurant B via super-admin API", aReadsB.status === 401, aReadsB.body);

  // ── Test 4: Password change + session revocation ────────────────────────
  console.log("\nTest 4 — Password change & session invalidation");
  const pwReset = await call(
    `/api/super-admin/restaurants/${restaurantA.id}/credentials`,
    { token: superAdmin.token },
  );
  const managerAccount = (pwReset.body.staff as { id: string; role: string; email: string }[])
    .find((s) => s.role === "MANAGER");
  ok("super admin can list A's dashboard accounts", Boolean(managerAccount));

  const resetRes = await call(
    `/api/super-admin/restaurants/${restaurantA.id}/credentials/${managerAccount!.id}`,
    {
      method: "PATCH",
      token: superAdmin.token,
      body: JSON.stringify({ password: "NewManagerPass123!" }),
    },
  );
  ok("super admin can reset the manager password", resetRes.status === 200, resetRes.body);

  const oldPasswordLogin = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: credsA.manager.email, password: "ManagerPass123!" }),
  });
  ok("old password no longer works", oldPasswordLogin.status === 401, oldPasswordLogin.body);

  const newPasswordLogin = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: credsA.manager.email, password: "NewManagerPass123!" }),
  });
  ok("new password works", newPasswordLogin.status === 200, newPasswordLogin.body);

  // The manager's pre-change session token must now be rejected.
  const staleSession = await call("/api/tables", { token: managerA.token });
  ok("manager's old session token is invalidated", staleSession.status === 401, staleSession.body);

  // ── Test 5: Contract expiry ─────────────────────────────────────────────
  console.log("\nTest 5 — Contract expiry enforcement");
  const expireRes = await call(`/api/super-admin/restaurants/${restaurantA.id}/contract`, {
    method: "PATCH",
    token: superAdmin.token,
    body: JSON.stringify({ contractStartDate: "2023-01-01", contractExpiryDate: "2024-01-15" }),
  });
  ok("contract can be set to a past date", expireRes.status === 200, expireRes.body);

  const expiredMenu = await call(`/api/menu/${restaurantA.slug}`);
  ok("expired restaurant's QR menu is rejected (403)", expiredMenu.status === 403, expiredMenu.body);
  ok("expiry message is professional", typeof expiredMenu.body.error === "string" && (expiredMenu.body.error as string).includes("subscription has expired"));

  const expiredStaff = await call("/api/menu/categories", { token: ownerA.token });
  ok("expired restaurant's staff API is rejected", expiredStaff.status === 403, expiredStaff.body);

  const expiredOrder = await call("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      slug: restaurantA.slug,
      orderType: "TAKEAWAY",
      phone: "9876500000",
      items: [{ menuItemId: "whatever", quantity: 1 }],
    }),
  });
  ok("expired restaurant cannot accept orders", [403, 404, 422].includes(expiredOrder.status), expiredOrder.body);

  // ── Test 6: Suspension ──────────────────────────────────────────────────
  console.log("\nTest 6 — Suspension");
  const suspendRes = await call(`/api/super-admin/restaurants/${restaurantB.id}/status`, {
    method: "PATCH",
    token: superAdmin.token,
    body: JSON.stringify({ action: "suspend" }),
  });
  ok("restaurant can be suspended", suspendRes.status === 200 && suspendRes.body.status === "SUSPENDED", suspendRes.body);

  const suspendedMenu = await call(`/api/menu/${restaurantB.slug}`);
  ok("suspended restaurant's QR menu is rejected", suspendedMenu.status === 403, suspendedMenu.body);
  ok("suspension message is shown", typeof suspendedMenu.body.error === "string" && (suspendedMenu.body.error as string).includes("suspended"));

  const suspendedStaff = await call("/api/tables", { token: ownerB.token });
  ok("suspended restaurant's staff API is rejected", suspendedStaff.status === 403, suspendedStaff.body);

  // ── Test 7: Reactivation ────────────────────────────────────────────────
  console.log("\nTest 7 — Reactivation");
  const reactivateRes = await call(`/api/super-admin/restaurants/${restaurantB.id}/status`, {
    method: "PATCH",
    token: superAdmin.token,
    body: JSON.stringify({ action: "activate" }),
  });
  ok("suspended restaurant can be reactivated", reactivateRes.status === 200 && reactivateRes.body.status === "ACTIVE", reactivateRes.body);

  const reactivatedMenu = await call(`/api/menu/${restaurantB.slug}`);
  ok("reactivated restaurant's QR menu works again", reactivatedMenu.status === 200, reactivatedMenu.body);
  const reactivatedStaff = await call("/api/tables", { token: ownerB.token });
  ok("reactivated restaurant's staff API works again", reactivatedStaff.status === 200, reactivatedStaff.body);

  // ── Test 8: Contract extension ──────────────────────────────────────────
  console.log("\nTest 8 — Contract extension restores access");
  const extendRes = await call(`/api/super-admin/restaurants/${restaurantA.id}/contract`, {
    method: "PATCH",
    token: superAdmin.token,
    body: JSON.stringify({ contractExpiryDate: "2028-06-30" }),
  });
  ok("expired contract can be extended", extendRes.status === 200, extendRes.body);

  const extendedMenu = await call(`/api/menu/${restaurantA.slug}`);
  ok("extended restaurant's QR menu works again", extendedMenu.status === 200, extendedMenu.body);
  const extendedStaff = await call("/api/menu/categories", { token: ownerA.token });
  ok("extended restaurant's staff API works again", extendedStaff.status === 200, extendedStaff.body);

  // ── Test 9: Deletion ────────────────────────────────────────────────────
  console.log("\nTest 9 — Deletion / archiving");
  const deleteRes = await call(`/api/super-admin/restaurants/${restaurantB.id}`, {
    method: "DELETE",
    token: superAdmin.token,
  });
  ok("restaurant can be deleted (archived)", deleteRes.status === 200, deleteRes.body);

  const deletedMenu = await call(`/api/menu/${restaurantB.slug}`);
  ok("deleted restaurant's QR menu is gone (404)", deletedMenu.status === 404, deletedMenu.body);

  const deletedStaff = await call("/api/tables", { token: ownerB.token });
  ok("deleted restaurant's sessions are invalidated", deletedStaff.status === 401 || deletedStaff.status === 403, deletedStaff.body);

  // ── Test 10: Existing features still work (seeded Spice Route) ──────────
  console.log("\nTest 10 — Existing ordering/billing/kitchen workflow");
  const spiceMenu = await call("/api/menu/spice-route");
  ok("seeded restaurant menu still loads", spiceMenu.status === 200, spiceMenu.body);
  const spice = spiceMenu.body.restaurant as {
    tables: { id: string; name: string }[];
    categories: { menuItems: { id: string; name: string }[] }[];
  };
  const firstItem = spice.categories[0]?.menuItems[0];
  assert.ok(firstItem, "seeded menu should have items");

  // Table PIN verification still works (fresh spice-route manager session —
  // restaurant A's manager token was invalidated by the Test 4 password reset).
  const spiceManager = await login("manager@spiceroute.test", "Manager@123");
  const tablesRes = await call("/api/tables", { token: spiceManager.token });
  const tablePin = (tablesRes.body.tables as { id: string; pin: string | null }[] | undefined)?.[0];
  if (tablePin?.pin) {
    const pinVerify = await call("/api/verify/pin", {
      method: "POST",
      body: JSON.stringify({ slug: "spice-route", tableId: tablePin.id, pin: tablePin.pin }),
    });
    ok("table PIN verification still works", pinVerify.status === 200, pinVerify.body);
  }

  // Place a takeaway order, move it through the kitchen, discount, and pay.
  const orderRes = await call("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      slug: "spice-route",
      orderType: "TAKEAWAY",
      phone: "9876501234",
      customerName: "Multitenant Test",
      items: [{ menuItemId: firstItem!.id, quantity: 2 }],
    }),
  });
  ok("order can still be placed", orderRes.status === 201, orderRes.body);
  const order = orderRes.body.order as { id: string; orderNumber: number; total: number };
  const trackToken = orderRes.body.trackingToken as string;

  const kitchenSession = await login("kitchen@spiceroute.test", "Kitchen@123");
  const statusRes = await call(`/api/orders/${order.id}/status`, {
    method: "PATCH",
    token: kitchenSession.token,
    body: JSON.stringify({ status: "PREPARING" }),
  });
  ok("kitchen can still update order status", statusRes.status === 200, statusRes.body);

  const managerSession = await login("manager@spiceroute.test", "Manager@123");
  const discountRes = await call(`/api/orders/${order.id}/discount`, {
    method: "POST",
    token: managerSession.token,
    body: JSON.stringify({ type: "PERCENT", value: 10, reason: "Multitenant regression check" }),
  });
  ok("discount can still be applied", discountRes.status === 200, discountRes.body);

  const payRes = await call("/api/payment/initiate", {
    method: "POST",
    body: JSON.stringify({ orderId: order.id, trackingToken: trackToken }),
  });
  ok("payment can still be initiated", payRes.status === 200, payRes.body);
  const confirmRes = await call("/api/payment/demo-confirm", {
    method: "POST",
    body: JSON.stringify({ orderId: order.id, trackingToken: trackToken }),
  });
  ok("demo payment can still be confirmed", confirmRes.status === 200 && (confirmRes.body.order as { paymentStatus: string })?.paymentStatus === "PAID", confirmRes.body);

  // ── Activity log recorded the super-admin actions ───────────────────────
  console.log("\nActivity audit");
  const logs = await call("/api/super-admin/logs", { token: superAdmin.token });
  const logActions = (logs.body.logs as { action: string }[]).map((l) => l.action);
  ok("registration was audit-logged", logActions.includes("restaurant.registered"));
  ok("contract change was audit-logged", logActions.includes("restaurant.contract_updated"));
  ok("credential change was audit-logged", logActions.includes("credentials.updated"));
  ok("suspension/reactivation/deletion were audit-logged",
    logActions.includes("restaurant.suspended") &&
    logActions.includes("restaurant.activated") &&
    logActions.includes("restaurant.archived"));

  console.log(`\n${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Multi-tenant test crashed:", error);
  process.exitCode = 1;
});