import { expect, test, type Page } from "@playwright/test";
import { staffLogin } from "./helpers";

/** Create a fresh takeaway order via the public API and return its order number. */
async function createE2EOrder(page: Page): Promise<number> {
  const result = await page.evaluate(async () => {
    let lastInfo = "no menu item found";
    for (let attempt = 0; attempt < 3; attempt++) {
      const menu = await fetch("/api/menu/spice-route").then((r) => r.json());
      const categories = menu.restaurant?.categories ?? [];
      let item: { id: string } | undefined;
      for (const category of categories) {
        if (category.menuItems?.[0]) { item = category.menuItems[0]; break; }
      }
      if (item) {
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            slug: "spice-route",
            orderType: "TAKEAWAY",
            phone: "9876543210",
            items: [{ menuItemId: item.id, quantity: 1 }],
          }),
        });
        const data = await res.json();
        return { ok: res.ok, status: res.status, orderNumber: data.order?.orderNumber ?? data.orderNumber };
      }
      lastInfo = `no item across ${categories.length} categories`;
      await new Promise((r) => setTimeout(r, 400));
    }
    return { ok: false, status: 0, error: lastInfo };
  });
  expect(result.ok, `order creation failed (status ${result.status}): ${JSON.stringify(result)}`).toBe(true);
  return result.orderNumber;
}

/** Open the Orders tab and return the order card for a specific order number. */
async function orderCard(page: Page, orderNumber: number) {
  await page.getByRole("tab", { name: "Orders", exact: true }).click();
  const card = page.locator("article").filter({ hasText: `#${orderNumber}` }).first();
  // Nudge a re-fetch in case the create raced the initial load, then wait.
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(card).toBeVisible({ timeout: 20_000 });
  return card;
}

test.describe("Manager workflows", () => {
  test("manager can sign in and reach the workspace", async ({ page }) => {
    await staffLogin(page, "MANAGER");
    await expect(page).toHaveURL(/\/manager/);
    await expect(page.getByRole("heading", { name: "Manager workspace" })).toBeVisible();
  });

  test("manager sees tables and can start a shift", async ({ page }) => {
    await staffLogin(page, "MANAGER");
    await page.getByRole("tab", { name: "Tables", exact: true }).click();
    await expect(page.getByText(/seats \d/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /start shift/i })).toBeVisible();
  });

  test("manager sees active orders", async ({ page }) => {
    await staffLogin(page, "MANAGER");
    await page.getByRole("tab", { name: "Orders", exact: true }).click();
    await expect(page.getByRole("button", { name: "Discount" }).first()).toBeVisible();
  });

  test("manager can apply a discount to an order", async ({ page }) => {
    await staffLogin(page, "MANAGER");
    // Create a fresh order so the test is independent of prior-test state.
    const orderNumber = await createE2EOrder(page);
    await page.goto("/manager");
    const card = await orderCard(page, orderNumber);
    await card.getByRole("button", { name: "Discount" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByLabel("Reason (logged)").fill("E2E regular guest discount");
    await page.getByRole("button", { name: "Apply discount" }).click();
    // onApplied closes the dialog only on success.
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("manager can request owner approval for a large discount", async ({ page }) => {
    await staffLogin(page, "MANAGER");
    const orderNumber = await createE2EOrder(page);
    await page.goto("/manager");
    const card = await orderCard(page, orderNumber);
    await card.getByRole("button", { name: "Discount" }).click();
    await page.getByLabel("Percentage").fill("20");
    await page.getByLabel("Reason (logged)").fill("E2E large discount for approval");
    await page.getByRole("button", { name: "Apply discount" }).click();
    await expect(page.getByText(/Discounts over 15% need owner approval/)).toBeVisible();
    await page.getByRole("button", { name: /Request owner approval instead/i }).click();
    await expect(page.getByText(/Approval requested/).first()).toBeVisible();
  });

  test("manager can resolve a service request", async ({ page }) => {
    await staffLogin(page, "MANAGER");
    // Create a fresh request so the test is independent of seed/prior-run state.
    const created = await page.evaluate(async () => {
      const verify = await fetch("/api/verify/location", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: "spice-route", latitude: 23.0225, longitude: 72.5714 }),
      }).then((r) => r.json());
      const tables = await fetch("/api/tables").then((r) => r.json());
      const tableId = tables.tables?.[0]?.id;
      if (!tableId || !verify.verificationToken) return false;
      const res = await fetch("/api/service-request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: "spice-route",
          tableId,
          type: "WAITER",
          note: "E2E created request",
          verificationToken: verify.verificationToken,
        }),
      });
      return res.ok;
    });
    expect(created).toBe(true);
    // The Requests tab shows a count badge once requests exist, so match by regex.
    await page.getByRole("tab", { name: /Requests/ }).click();
    const resolve = page.getByRole("button", { name: /resolve/i }).first();
    await expect(resolve).toBeVisible();
    await resolve.click();
  });

  test("manager can log out", async ({ page }) => {
    await staffLogin(page, "MANAGER");
    await page.getByRole("button", { name: /log out/i }).click();
    await page.waitForURL(/\/login/);
  });
});