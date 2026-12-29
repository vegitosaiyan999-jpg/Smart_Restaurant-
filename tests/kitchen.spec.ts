import { expect, test } from "@playwright/test";
import { staffLogin } from "./helpers";

test.describe("Kitchen workflows", () => {
  test("kitchen can sign in and reach the kitchen display", async ({ page }) => {
    await staffLogin(page, "KITCHEN");
    await expect(page).toHaveURL(/\/kds/);
    await expect(page.getByRole("heading", { name: "Kitchen display" })).toBeVisible();
  });

  test("KDS shows the three workflow columns and incoming orders", async ({ page }) => {
    await staffLogin(page, "KITCHEN");
    await expect(page.getByRole("heading", { name: "New orders" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "In the kitchen" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ready to serve" })).toBeVisible();
  });

  test("kitchen can advance an order to the next stage", async ({ page }) => {
    await staffLogin(page, "KITCHEN");
    const startCooking = page.getByRole("button", { name: /start cooking/i });
    await expect(startCooking.first()).toBeVisible();
    const before = await startCooking.count();
    await startCooking.first().click();
    // Advancing a PLACED ticket moves it into PREPARING, reducing the count.
    await expect(startCooking).toHaveCount(before - 1);
  });

  test("kitchen is redirected away from owner-only pages", async ({ page }) => {
    await staffLogin(page, "KITCHEN");
    await page.goto("/owner");
    await page.waitForURL(/\/dashboard/);
  });

  test("kitchen can log out", async ({ page }) => {
    await staffLogin(page, "KITCHEN");
    await page.getByRole("button", { name: /log out/i }).click();
    await page.waitForURL(/\/login/);
  });
});