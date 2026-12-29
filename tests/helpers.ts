import { type Page } from "@playwright/test";

/**
 * Shared helpers for the E2E suites. Demo credentials are public (they are
 * printed on the sign-in screens and in the README) so they are safe to use in
 * tests; they are kept out of test titles/reports where practical.
 */
export const DEMO = {
  staff: {
    OWNER: { email: "owner@spiceroute.test", password: "Owner@123", home: "/owner" },
    MANAGER: { email: "manager@spiceroute.test", password: "Manager@123", home: "/manager" },
    CASHIER: { email: "cashier@spiceroute.test", password: "Cashier@123", home: "/manager" },
    KITCHEN: { email: "kitchen@spiceroute.test", password: "Kitchen@123", home: "/kds" },
  },
  superAdmin: { email: "superadmin@restaurantos.test", password: "SuperAdmin@123" },
  restaurantSlug: "spice-route",
  ownerDiscountPin: "2468",
} as const;

export type StaffRole = keyof typeof DEMO.staff;

/** Sign in a staff member and wait for the role-specific dashboard. */
export async function staffLogin(page: Page, role: StaffRole) {
  const creds = DEMO.staff[role];
  await page.goto("/login");
  await page.getByLabel("Email").fill(creds.email);
  await page.getByLabel("Password").fill(creds.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(`**${creds.home}`, { timeout: 20_000 });
}

/** Sign in the platform Super Admin and wait for the console. */
export async function superAdminLogin(page: Page) {
  await page.goto("/super-admin/login");
  await page.getByLabel("Admin email").fill(DEMO.superAdmin.email);
  await page.getByLabel("Password").fill(DEMO.superAdmin.password);
  await page.getByRole("button", { name: /sign in to super admin/i }).click();
  await page.waitForURL("**/super-admin", { timeout: 20_000 });
}

/** A short unique suffix so tests never collide on names/emails. */
export function uniqueTag(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Attach console + page-error listeners and return their collectors. Tests can
 * assert these stay empty (requirement: no unexpected console/page errors).
 */
export function trackBrowserErrors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  return { consoleErrors, pageErrors };
}

/** Benign console noise that should not fail a "no errors" assertion. */
export const BENIGN_CONSOLE_PATTERNS = [
  /favicon/i,
  /Download the React DevTools/i,
  /\[HMR\]|Hot Module Replacement|webpack/i,
  /net::ERR_/i,
  /Failed to load resource/i,
  /socket|websocket|poll/i,
];

export function isBenignConsoleError(text: string): boolean {
  return BENIGN_CONSOLE_PATTERNS.some((re) => re.test(text));
}