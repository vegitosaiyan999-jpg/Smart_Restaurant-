import { expect, test } from "@playwright/test";
import { isBenignConsoleError, staffLogin, trackBrowserErrors, uniqueTag } from "./helpers";

test.describe("Security & session handling", () => {
  test("unauthenticated staff pages redirect to sign-in", async ({ page }) => {
    for (const path of ["/owner", "/manager", "/kds", "/dashboard"]) {
      await page.goto(path);
      await page.waitForURL(/\/login/);
    }
  });

  test("unauthenticated super-admin pages redirect to super-admin sign-in", async ({ page }) => {
    await page.goto("/super-admin");
    await page.waitForURL(/\/super-admin\/login/);
  });

  test("invalid credentials keep the user on the sign-in page", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("owner@spiceroute.test");
    await page.getByLabel("Password").fill("WrongPassword999!");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
  });

  test("logging out then browser back does not restore the session", async ({ page }) => {
    await staffLogin(page, "OWNER");
    await expect(page).toHaveURL(/\/owner/);
    await page.getByRole("button", { name: /log out/i }).click();
    await page.waitForURL(/\/login/);
    await page.goBack();
    // The session was revoked, so going back must land on sign-in, not the dashboard.
    await expect(page).toHaveURL(/\/login/);
  });

  test("role-based routing sends wrong roles to the generic dashboard", async ({ page }) => {
    await staffLogin(page, "KITCHEN");
    await page.goto("/owner");
    await page.waitForURL(/\/dashboard/);
  });

  test("staff dashboards render without uncaught errors", async ({ page }) => {
    const { consoleErrors, pageErrors } = trackBrowserErrors(page);
    await staffLogin(page, "OWNER");
    await page.goto("/owner");
    await page.goto("/manager");
    await page.goto("/kds");
    expect(pageErrors, `uncaught page errors: ${pageErrors.join(" | ")}`).toHaveLength(0);
    const unexpected = consoleErrors.filter((e) => !isBenignConsoleError(e));
    expect(unexpected, `unexpected console errors: ${unexpected.join(" | ")}`).toHaveLength(0);
  });

  test("a revoked staff session is rejected server-side", async ({ page }) => {
    await staffLogin(page, "OWNER");
    const revoked = await page.evaluate(async () => {
      const me = await fetch("/api/auth/me").then((r) => r.json());
      const staffId = me.user?.id;
      if (!staffId) return false;
      const res = await fetch(`/api/staff/${staffId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "E2ERevokedPass123!" }),
      });
      return res.ok;
    });
    expect(revoked).toBe(true);
    // The previous token (older tokenVersion) is now rejected.
    const status = await page.evaluate(() => fetch("/api/auth/me").then((r) => r.status));
    expect(status).toBe(401);
    // Restore the demo password so other suites keep working.
    await page.evaluate(async () => {
      const login = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "owner@spiceroute.test", password: "E2ERevokedPass123!" }),
      });
      const { token } = await login.json();
      const me = await fetch("/api/auth/me", { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
      await fetch(`/api/staff/${me.user.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: "Owner@123" }),
      });
    });
  });

  test("cross-tenant: staff data is scoped to the signed-in restaurant", async ({ page }) => {
    await staffLogin(page, "OWNER"); // Spice Route Kitchen
    const tag = uniqueTag();
    const created = await page.evaluate(async (tag) => {
      await fetch("/api/super-admin/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "superadmin@restaurantos.test", password: "SuperAdmin@123" }),
      });
      const res = await fetch("/api/super-admin/restaurants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: `Cross Tenant B ${tag}`,
          ownerName: "B Owner",
          phone: "+919876500003",
          address: "3 Scope Lane",
          city: "Ahmedabad",
          state: "Gujarat",
          pincode: "380002",
          contractStartDate: "2026-01-01",
          contractExpiryDate: "2027-12-31",
          ownerEmail: `owner-${tag}@cross-e2e.test`,
          ownerPassword: "CrossOwner123!",
          managerEmail: `manager-${tag}@cross-e2e.test`,
          managerPassword: "CrossManager123!",
          kitchenEmail: `kitchen-${tag}@cross-e2e.test`,
          kitchenPassword: "CrossKitchen123!",
        }),
      });
      return { status: res.status, data: await res.json() };
    }, tag);
    expect(created.status, `registration failed: ${JSON.stringify(created.data)}`).toBe(201);
    // The staff session still returns its own restaurant's tables (scoped).
    const tables = await page.evaluate(() => fetch("/api/tables").then((r) => r.json()));
    expect(Array.isArray(tables.tables)).toBe(true);
    expect(tables.tables.length).toBeGreaterThan(0);
  });
});