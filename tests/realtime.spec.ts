import { expect, test } from "@playwright/test";
import { staffLogin, uniqueTag } from "./helpers";

test.describe("Realtime cross-tenant isolation", () => {
  test("an order in one tenant never appears in another tenant's KDS", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    // Tenant A — the seeded Spice Route Kitchen. Its KDS uses a real Socket.IO
    // connection (no UI simulation).
    await staffLogin(pageA, "OWNER");
    await pageA.goto("/kds");
    await expect(pageA.getByRole("heading", { name: "Kitchen display" })).toBeVisible();

    // Tenant B — register a second restaurant with known staff passwords via the
    // Super Admin API. Navigate first so relative fetch URLs resolve in pageB.
    const tag = uniqueTag();
    await pageB.goto("/");
    const tenantB = await pageB.evaluate(async (tag) => {
      await fetch("/api/super-admin/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "superadmin@restaurantos.test",
          password: "SuperAdmin@123",
        }),
      });
      const res = await fetch("/api/super-admin/restaurants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: `Realtime Tenant B ${tag}`,
          ownerName: "B Owner",
          phone: "+919876500009",
          address: "10 Test Street",
          city: "Ahmedabad",
          state: "Gujarat",
          pincode: "380001",
          contractStartDate: "2026-01-01",
          contractExpiryDate: "2027-12-31",
          ownerEmail: `owner-${tag}@rtb-e2e.test`,
          ownerPassword: "TenantBOwner123!",
          managerEmail: `manager-${tag}@rtb-e2e.test`,
          managerPassword: "TenantBManager123!",
          kitchenEmail: `kitchen-${tag}@rtb-e2e.test`,
          kitchenPassword: "TenantBKitchen123!",
        }),
      });
      return { status: res.status, data: await res.json() };
    }, tag);
    const ownerEmail = tenantB.data?.credentials?.owner?.email;
    expect(ownerEmail, `registration failed (status ${tenantB.status}): ${JSON.stringify(tenantB.data)}`).toBeTruthy();

    // Tenant B KDS in its own browser context (real Socket.IO).
    await pageB.goto("/login");
    await pageB.getByLabel("Email").fill(ownerEmail);
    await pageB.getByLabel("Password").fill("TenantBOwner123!");
    await pageB.getByRole("button", { name: /sign in/i }).click();
    await pageB.waitForURL(/\/(owner|manager|kds|dashboard)/);
    await pageB.goto("/kds");
    await expect(pageB.getByRole("heading", { name: "Kitchen display" })).toBeVisible();

    // Place an order in tenant A over the API (server-priced).
    const order = await pageA.evaluate(async () => {
      const menu = await fetch("/api/menu/spice-route").then((r) => r.json());
      const categories = menu.restaurant?.categories ?? [];
      let item: { id: string } | undefined;
      for (const category of categories) {
        if (category.menuItems?.[0]) { item = category.menuItems[0]; break; }
      }
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: "spice-route",
          orderType: "TAKEAWAY",
          phone: "9876543210",
          items: [{ menuItemId: item?.id, quantity: 1 }],
        }),
      });
      return res.json();
    });
    const orderNumber = order.order?.orderNumber ?? order.orderNumber;
    expect(orderNumber, "order should be created").toBeTruthy();

    // Reload tenant A's KDS and force a fresh fetch (the board boots from an
    // offline cache, so nudge a live re-fetch) so the new order renders.
    await pageA.goto("/kds");
    await pageA.getByRole("button", { name: /refresh orders/i }).click();
    await expect(pageA.getByText(`#${orderNumber}`).first()).toBeVisible({ timeout: 15_000 });

    // Tenant B's KDS must never show tenant A's order.
    await pageB.goto("/kds");
    await pageB.getByRole("button", { name: /refresh orders/i }).click();
    await expect(pageB.getByText(`#${orderNumber}`)).toHaveCount(0);

    await ctxA.close();
    await ctxB.close();
  });
});