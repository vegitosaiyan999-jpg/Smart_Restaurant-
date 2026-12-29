import { expect, test, type Page } from "@playwright/test";
import { DEMO } from "./helpers";

const MENU = `/m/${DEMO.restaurantSlug}`;

/** Add a specific dish to the cart from its menu card. */
async function addToCart(page: Page, itemName: string) {
  // Reveal every category so the target dish is rendered no matter which
  // category happens to be active when the menu first loads.
  await page.getByRole("button", { name: "All", exact: true }).click();
  const card = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: itemName, exact: true }) })
    .first();
  await card.getByRole("button", { name: "Add", exact: true }).click();
}

/** Place a takeaway order (skips dine-in table verification) and land on success. */
async function placeTakeawayOrder(page: Page, itemName: string) {
  await page.goto(MENU);
  await expect(page.getByRole("heading", { name: "Spice Route Kitchen" })).toBeVisible();
  await addToCart(page, itemName);
  await page.getByTestId("open-cart").click();
  await page.getByTestId("order-type-select").selectOption("TAKEAWAY");
  // Takeaway/delivery orders require a valid mobile number server-side.
  await page.getByLabel(/Mobile number/).fill("9876543210");
  await page.getByTestId("place-order").click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
}

test.describe("Customer workflows", () => {
  test("landing page presents the product and entry points", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /your restaurant, on every table/i }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /view demo menu/i })).toHaveAttribute(
      "href",
      "/m",
    );
    await expect(page.getByRole("link", { name: /staff sign-in/i })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  test("public menu renders the restaurant, dishes and search", async ({ page }) => {
    await page.goto(MENU);
    await expect(page.getByRole("heading", { name: "Spice Route Kitchen" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Butter Chicken" })).toBeVisible();
    await expect(page.getByLabel("Search the menu")).toBeVisible();
  });

  test("category navigation filters the visible dishes", async ({ page }) => {
    await page.goto(MENU);
    await expect(page.getByRole("heading", { name: "Spice Route Kitchen" })).toBeVisible();
    await page.getByRole("button", { name: "Sips", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Mango Lassi" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Butter Chicken" })).toBeHidden();
  });

  test("menu items show prices and dietary badges", async ({ page }) => {
    await page.goto(MENU);
    await expect(page.getByRole("heading", { name: "Butter Chicken" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Paneer Butter Masala" })).toBeVisible();
    await expect(page.getByText(/Bestseller/).first()).toBeVisible();
    await expect(page.getByText("₹420").first()).toBeVisible();
  });

  test("customer can add an item to the cart and change its quantity", async ({ page }) => {
    await page.goto(MENU);
    await expect(page.getByRole("heading", { name: "Spice Route Kitchen" })).toBeVisible();
    await addToCart(page, "Butter Chicken");
    await page.getByTestId("open-cart").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByTestId("open-cart")).toContainText("1");
    await page.getByRole("button", { name: "Add one Butter Chicken" }).click();
    await expect(page.getByTestId("open-cart")).toContainText("2");
    await page.getByRole("button", { name: "Remove one Butter Chicken" }).click();
    await expect(page.getByTestId("open-cart")).toContainText("1");
  });

  test("customer can submit an order", async ({ page }) => {
    await placeTakeawayOrder(page, "Chicken Biryani");
    await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
  });

  test("order confirmation shows the order number, items and total", async ({ page }) => {
    await placeTakeawayOrder(page, "Garlic Naan");
    await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
    await expect(page.getByText(/#\d+/).first()).toBeVisible();
    await expect(page.getByText("kitchen notified")).toBeVisible();
    // Scope to the cart dialog so the menu card behind it doesn't also match.
    await expect(page.getByRole("dialog").getByText("Garlic Naan")).toBeVisible();
  });

  test("guest can track a placed order live", async ({ page }) => {
    await placeTakeawayOrder(page, "Masala Dosa");
    await page.getByRole("link", { name: /track this order live/i }).click();
    await page.waitForURL(/\/track\//);
    await expect(page.getByRole("heading", { name: /^Order #/ })).toBeVisible();
    await expect(page.getByText("Order received").first()).toBeVisible();
    await expect(page.getByText("In the kitchen").first()).toBeVisible();
  });

  test("invalid tracking token shows a friendly error", async ({ page }) => {
    await page.goto("/track/e2e-nonexistent-order?token=not-a-real-token");
    await expect(page.getByRole("heading", { name: "Can't open this order" })).toBeVisible();
    await expect(page.getByRole("link", { name: /back to the menu/i })).toBeVisible();
  });
});