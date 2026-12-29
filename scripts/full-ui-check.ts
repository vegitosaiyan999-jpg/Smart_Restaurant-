import puppeteer, { type Browser } from "puppeteer-core";

const BASE = process.env.SHOT_BASE_URL ?? "http://localhost:3000";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

type AuthKind = "staff" | "superadmin";

const STAFF_CREDS = { email: "owner@spiceroute.test", password: "Owner@123" };
const SUPER_CREDS = { email: "superadmin@restaurantos.test", password: "SuperAdmin@123" };

async function loginAs(page: import("puppeteer-core").Page, kind: AuthKind) {
  const creds = kind === "staff" ? STAFF_CREDS : SUPER_CREDS;
  const endpoint = kind === "staff" ? "/api/auth/login" : "/api/super-admin/auth/login";
  await page.evaluate(
    async (url: string, body: { email: string; password: string }) => {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    `${BASE}${endpoint}`,
    creds,
  );
}

async function check(
  browser: Browser,
  name: string,
  url: string,
  auth: AuthKind | null,
  expected: string[],
): Promise<boolean> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 950 });
  const pageErrors: string[] = [];
  page.on("pageerror", (err: unknown) => pageErrors.push(String(err)));
  if (auth) {
    await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 45000 });
    await loginAs(page, auth);
  }
  await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 });
  // Poll until every expected string has rendered — client-side data fetching
  // (and first-compile in dev) can take a moment longer than a fixed delay.
  const deadline = Date.now() + 12_000;
  let text = "";
  while (Date.now() < deadline) {
    text = await page.evaluate(() => document.body.innerText);
    const lower = text.toLowerCase();
    if (expected.every((s) => lower.includes(s.toLowerCase()))) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  // Case-insensitive: some labels use CSS text-transform (e.g. uppercase table
  // headers), which innerText reflects.
  const lowerText = text.toLowerCase();
  const missing = expected.filter((s) => !lowerText.includes(s.toLowerCase()));
  const hasErrorBoundary =
    /something went wrong|application error|unhandled runtime|error occurred/i.test(text);
  const pass =
    missing.length === 0 && !hasErrorBoundary && pageErrors.length === 0;
  console.log(
    `${pass ? "PASS" : "FAIL"}  ${name}` +
      (missing.length ? `  missing: ${missing.join(", ")}` : "") +
      (hasErrorBoundary ? "  [error boundary]" : "") +
      (pageErrors.length ? `  [errors: ${pageErrors.slice(0, 2).join(" | ")}]` : ""),
  );
  await page.close();
  return pass;
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  let allPass = true;
  try {
    // Staff surfaces (existing dashboards must keep working).
    allPass =
      (await check(browser, "staff login", `${BASE}/login`, null, [
        "Smart Restaurant OS",
        "Staff sign-in",
        "Demo accounts",
      ])) && allPass;
    allPass =
      (await check(browser, "staff dashboard", `${BASE}/dashboard`, "staff", [
        "Welcome",
      ])) && allPass;
    allPass =
      (await check(browser, "customer menu", `${BASE}/m`, null, [
        "Spice Route Kitchen",
        "Butter Chicken",
        "Cart",
      ])) && allPass;
    allPass =
      (await check(browser, "owner dashboard", `${BASE}/owner`, "staff", [
        "Owner dashboard",
        "Sales",
        "Menu",
        "Approvals",
      ])) && allPass;
    allPass =
      (await check(browser, "manager workspace", `${BASE}/manager`, "staff", [
        "Manager workspace",
        "Tables",
        "Start shift",
      ])) && allPass;
    allPass =
      (await check(browser, "kitchen display", `${BASE}/kds`, "staff", [
        "Kitchen display",
        "New orders",
        "Ready to serve",
      ])) && allPass;

    // Super Admin surfaces.
    allPass =
      (await check(browser, "super-admin login", `${BASE}/super-admin/login`, null, [
        "Super Admin",
        "Restricted area",
        "Sign in to Super Admin",
      ])) && allPass;
    allPass =
      (await check(browser, "super-admin dashboard", `${BASE}/super-admin`, "superadmin", [
        "Dashboard",
        "Total registered",
        "Add New Restaurant",
        "Activity Logs",
      ])) && allPass;
    allPass =
      (await check(browser, "add restaurant form", `${BASE}/super-admin/restaurants/new`, "superadmin", [
        "Add New Restaurant",
        "Restaurant information",
        "Contract / subscription",
        "Dashboard credentials",
        "Create Restaurant",
      ])) && allPass;
    allPass =
      (await check(browser, "registered restaurants", `${BASE}/super-admin/restaurants`, "superadmin", [
        "Registered Restaurants",
        "Expiring Soon",
        "Suspended",
      ])) && allPass;
    allPass =
      (await check(browser, "manage credentials", `${BASE}/super-admin/credentials`, "superadmin", [
        "Manage Credentials",
        "Owner Dashboard",
        "Revoke existing sessions",
      ])) && allPass;
    allPass =
      (await check(browser, "contract management", `${BASE}/super-admin/contracts`, "superadmin", [
        "Contract Management",
        "Days left",
        "Extend",
      ])) && allPass;
    allPass =
      (await check(browser, "activity logs", `${BASE}/super-admin/logs`, "superadmin", [
        "Activity Logs",
        "audit trail",
      ])) && allPass;
    allPass =
      (await check(browser, "account security", `${BASE}/super-admin/account`, "superadmin", [
        "Account / Security",
        "Change password",
        "Super Admin",
      ])) && allPass;
  } finally {
    await browser.close();
  }
  console.log(allPass ? "\nALL PAGES RENDER CORRECTLY" : "\nSOME PAGES HAVE ISSUES");
  if (!allPass) process.exitCode = 1;
}

main().catch((error) => {
  console.error("UI check failed:", error);
  process.exitCode = 1;
});