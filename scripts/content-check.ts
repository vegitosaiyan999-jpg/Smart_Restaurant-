import puppeteer, { type Browser, type Page } from "puppeteer-core";

const BASE = process.env.SHOT_BASE_URL ?? "http://localhost:3000";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

type Cred = { email: string; password: string };
type RoleName = "owner" | "manager" | "kitchen";

const CREDS: Record<RoleName, Cred> = {
  owner: { email: "owner@spiceroute.test", password: "Owner@123" },
  manager: { email: "manager@spiceroute.test", password: "Manager@123" },
  kitchen: { email: "kitchen@spiceroute.test", password: "Kitchen@123" },
};

async function login(page: Page, role: RoleName): Promise<void> {
  const { email, password } = CREDS[role];
  await page.evaluate(
    async (url: string, body: Cred) => {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    `${BASE}/api/auth/login`,
    { email, password },
  );
}

async function check(
  browser: Browser,
  name: string,
  url: string,
  role: RoleName | null,
  expected: string[],
): Promise<boolean> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const consoleErrors: string[] = [];
  page.on("pageerror", (err: unknown) => consoleErrors.push(String(err)));
  if (role) {
    await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 45000 });
    await login(page, role);
  }
  await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 });
  await new Promise((r) => setTimeout(r, 2000));
  const text = await page.evaluate(() => document.body.innerText);
  const missing = expected.filter((s) => !text.includes(s));
  const hasErrorBoundary = /something went wrong|application error|unhandled runtime/i.test(text);
  const pass = missing.length === 0 && !hasErrorBoundary && consoleErrors.length === 0;
  console.log(
    `${pass ? "PASS" : "FAIL"}  ${name}` +
      (missing.length ? `  missing: ${missing.join(", ")}` : "") +
      (hasErrorBoundary ? "  [error boundary visible]" : "") +
      (consoleErrors.length ? `  [page errors: ${consoleErrors.slice(0, 2).join(" | ")}]` : ""),
  );
  await page.close();
  return pass;
}

async function main(): Promise<void> {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  let allPass = true;
  try {
    allPass =
      (await check(browser, "landing", `${BASE}/`, null, [
        "Smart Restaurant OS",
        "whole",
        "Kitchen display",
        "Owner analytics",
      ])) && allPass;
    allPass =
      (await check(browser, "customer-menu", `${BASE}/m`, null, [
        "Spice Route Kitchen",
        "Butter Chicken",
        "Add",
        "Cart",
      ])) && allPass;
    allPass =
      (await check(browser, "login", `${BASE}/login`, null, [
        "Smart Restaurant OS",
        "Staff sign-in",
        "Demo accounts",
        "Sign in",
      ])) && allPass;
    allPass =
      (await check(browser, "owner-dashboard", `${BASE}/owner`, "owner", [
        "Owner dashboard",
        "Sales",
        "Menu",
        "Tables",
        "Reviews",
        "Approvals",
        "Logs",
      ])) && allPass;
    allPass =
      (await check(browser, "manager-workspace", `${BASE}/manager`, "manager", [
        "Manager workspace",
        "Tables",
        "Orders",
        "Requests",
        "Start shift",
      ])) && allPass;
    allPass =
      (await check(browser, "kds", `${BASE}/kds`, "kitchen", [
        "Kitchen display",
        "New orders",
        "In the kitchen",
        "Ready to serve",
      ])) && allPass;
  } finally {
    await browser.close();
  }
  console.log(allPass ? "\nALL PAGES RENDER CORRECTLY" : "\nSOME PAGES HAVE ISSUES");
  if (!allPass) process.exitCode = 1;
}

main().catch((error) => {
  console.error("content check failed:", error);
  process.exitCode = 1;
});
