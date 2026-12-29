import { expect, test } from "@playwright/test";
import { staffLogin, uniqueTag } from "./helpers";

test.describe("Owner workflows", () => {
  test("owner can sign in and reach the owner dashboard", async ({ page }) => {
    await staffLogin(page, "OWNER");
    await expect(page).toHaveURL(/\/owner/);
    await expect(page.getByRole("heading", { name: "Owner dashboard" })).toBeVisible();
  });

  test("owner dashboard shows sales analytics and recent orders", async ({ page }) => {
    await staffLogin(page, "OWNER");
    // Overview tab is the default; these confirm analytics loaded.
    await expect(page.getByText("Top dishes").first()).toBeVisible();
    await expect(page.getByText("Recent orders").first()).toBeVisible();
    await expect(page.getByText("Paid orders").first()).toBeVisible();
  });

  test("owner can manage the menu (add a category)", async ({ page }) => {
    await staffLogin(page, "OWNER");
    await page.getByRole("tab", { name: "Menu", exact: true }).click();
    const categoryName = `E2E Category ${uniqueTag()}`;
    await page.getByPlaceholder(/New category name/).fill(categoryName);
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByRole("heading", { name: categoryName })).toBeVisible();
  });

  test("owner can view reviews", async ({ page }) => {
    await staffLogin(page, "OWNER");
    await page.getByRole("tab", { name: "Reviews", exact: true }).click();
    // Seeded data includes one private-recovery and one public review.
    await expect(page.getByText(/Private recovery|Public/).first()).toBeVisible();
  });

  test("owner can open approvals and audit logs", async ({ page }) => {
    await staffLogin(page, "OWNER");
    await page.getByRole("tab", { name: "Approvals", exact: true }).click();
    await expect(page.getByText(/No pending discount approvals|off · order/).first()).toBeVisible();
    await page.getByRole("tab", { name: "Logs", exact: true }).click();
    await expect(page.getByText(/Discounts \(owner-only\)/).first()).toBeVisible();
  });

  test("owner can log out", async ({ page }) => {
    await staffLogin(page, "OWNER");
    await page.getByRole("button", { name: /log out/i }).click();
    await page.waitForURL(/\/login/);
    await expect(page.getByRole("heading", { name: /smart restaurant os/i }).first()).toBeVisible();
  });
});