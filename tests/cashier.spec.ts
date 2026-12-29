import { expect, test } from "@playwright/test";
import { staffLogin } from "./helpers";

test.describe("Cashier workflows", () => {
  test("cashier can sign in and reach billing", async ({ page }) => {
    await staffLogin(page, "CASHIER");
    await expect(page).toHaveURL(/\/manager/);
    await expect(page.getByRole("heading", { name: "Manager workspace" })).toBeVisible();
  });

  test("cashier can mark an order as cash paid", async ({ page }) => {
    await staffLogin(page, "CASHIER");
    await page.getByRole("tab", { name: "Orders", exact: true }).click();
    await page.getByRole("button", { name: /cash/i }).first().click();
    // The settlement should be reflected on the order.
    await expect(page.getByText(/paid/i).first()).toBeVisible();
  });

  test("cashier is redirected away from owner-only pages", async ({ page }) => {
    await staffLogin(page, "CASHIER");
    await page.goto("/owner");
    await page.waitForURL(/\/dashboard/);
  });

  test("cashier can log out", async ({ page }) => {
    await staffLogin(page, "CASHIER");
    await page.getByRole("button", { name: /log out/i }).click();
    await page.waitForURL(/\/login/);
  });
});