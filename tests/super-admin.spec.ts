import { expect, test } from "@playwright/test";
import { superAdminLogin, uniqueTag } from "./helpers";

test.describe("Super Admin workflows", () => {
  test("super admin can sign in to the private console", async ({ page }) => {
    await superAdminLogin(page);
    await expect(page).toHaveURL(/\/super-admin/);
  });

  test("super admin dashboard shows platform stats", async ({ page }) => {
    await superAdminLogin(page);
    await expect(page.getByText(/Total registered/i).first()).toBeVisible();
  });

  test("super admin sees the registered restaurants list", async ({ page }) => {
    await superAdminLogin(page);
    await page.goto("/super-admin/restaurants");
    await expect(
      page.getByRole("heading", { name: /Registered Restaurants/i }).first(),
    ).toBeVisible();
  });

  test("super admin can register a new restaurant", async ({ page }) => {
    await superAdminLogin(page);
    await page.goto("/super-admin/restaurants/new");
    const tag = uniqueTag();
    await page.getByLabel("Restaurant name").fill(`E2E Restaurant ${tag}`);
    await page.getByLabel("Owner full name").fill("E2E Owner");
    await page.getByLabel("Owner phone number").fill("+91 9876500000");
    await page.getByLabel("Address").fill("12 E2E Street, Test Nagar");
    await page.getByLabel("City").fill("Ahmedabad");
    await page.getByLabel("State").fill("Gujarat");
    await page.getByLabel("PIN code").fill("380001");
    await page.getByLabel("Contract start date").fill("2026-01-01");
    await page.getByLabel("Contract expiry date").fill("2027-12-31");
    // Dashboard credentials for Owner / Manager / Kitchen.
    await page.getByPlaceholder("owner@restaurant.com").fill(`e2e-owner-${tag}@restaurant.test`);
    await page.getByPlaceholder("manager@restaurant.com").fill(`e2e-manager-${tag}@restaurant.test`);
    await page.getByPlaceholder("kitchen@restaurant.com").fill(`e2e-kitchen-${tag}@restaurant.test`);
    const passwords = page.getByPlaceholder("Min. 8 characters");
    const confirms = page.getByPlaceholder("Re-enter password");
    for (let i = 0; i < 3; i++) {
      await passwords.nth(i).fill("E2EPassword123!");
      await confirms.nth(i).fill("E2EPassword123!");
    }
    await page.getByRole("button", { name: "Create Restaurant" }).click();
    await expect(
      page.getByRole("heading", { name: "Restaurant registered" }),
    ).toBeVisible();
  });

  test("super admin can manage contracts", async ({ page }) => {
    await superAdminLogin(page);
    await page.goto("/super-admin/contracts");
    await expect(
      page.getByRole("heading", { name: /Contract Management/i }).first(),
    ).toBeVisible();
    await expect(page.getByText(/Days left/i).first()).toBeVisible();
  });

  test("super admin can suspend and reactivate a restaurant", async ({ page }) => {
    await superAdminLogin(page);
    const ok = await page.evaluate(async () => {
      const data = await fetch("/api/super-admin/restaurants").then((r) => r.json());
      const list = Array.isArray(data) ? data : (data.restaurants ?? []);
      const target = list[0];
      if (!target) return false;
      const patch = (action: string) =>
        fetch(`/api/super-admin/restaurants/${target.id}/status`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        });
      const suspended = await patch("suspend");
      const reactivated = await patch("activate");
      return suspended.ok && reactivated.ok;
    });
    expect(ok).toBe(true);
  });

  test("super admin can log out", async ({ page }) => {
    await superAdminLogin(page);
    await page.getByRole("button", { name: /logout/i }).first().click();
    await page.waitForURL(/\/super-admin\/login/);
  });
});