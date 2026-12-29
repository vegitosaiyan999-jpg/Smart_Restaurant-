import puppeteer, { type Browser, type Page } from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SHOT_BASE_URL ?? "http://localhost:3000";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT = path.join(process.cwd(), ".tmp", "shots");
fs.mkdirSync(OUT, { recursive: true });

const CREDS = {
  owner: { email: "owner@spiceroute.test", password: "Owner@123" },
  manager: { email: "manager@spiceroute.test", password: "Manager@123" },
  kitchen: { email: "kitchen@spiceroute.test", password: "Kitchen@123" },
};

const SUPER_CREDS = { email: "superadmin@restaurantos.test", password: "SuperAdmin@123" };

type Role = keyof typeof CREDS | "superadmin";

async function login(page: Page, role: Role) {
  const url = role === "superadmin" ? `${BASE}/api/super-admin/auth/login` : `${BASE}/api/auth/login`;
  const body = role === "superadmin" ? SUPER_CREDS : CREDS[role];
  await page.evaluate(
    async (url: string, body: { email: string; password: string }) => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return res.json();
    },
    url,
    body,
  );
}

async function shot(
  browser: Browser,
  name: string,
  url: string,
  role?: Role,
  viewport?: { width: number; height: number },
) {
  const page = await browser.newPage();
  await page.setViewport(viewport ?? { width: 1440, height: 900 });
  if (role) {
    // Establish a same-origin context first so the login fetch isn't cross-origin.
    await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 45000 });
    await login(page, role);
  }
  await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 });
  // Give client components (charts, socket) a moment to render.
  await new Promise((r) => setTimeout(r, 3500));
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`saved ${name} -> ${file}`);
  await page.close();
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1440,900"],
  });
  try {
    await shot(browser, "01-landing", `${BASE}/`, undefined, { width: 1440, height: 1000 });
    await shot(browser, "02-customer-menu", `${BASE}/m`, undefined, { width: 430, height: 932 });
    await shot(browser, "03-login", `${BASE}/login`);
    await shot(browser, "04-owner-dashboard", `${BASE}/owner`, "owner", { width: 1440, height: 1000 });
    await shot(browser, "05-manager-workspace", `${BASE}/manager`, "manager", { width: 1440, height: 1000 });
    await shot(browser, "06-kds", `${BASE}/kds`, "kitchen", { width: 1440, height: 900 });
    await shot(browser, "07-super-admin-login", `${BASE}/super-admin/login`);
    await shot(browser, "08-super-admin-dashboard", `${BASE}/super-admin`, "superadmin", { width: 1440, height: 1000 });
    await shot(browser, "09-add-restaurant", `${BASE}/super-admin/restaurants/new`, "superadmin", { width: 1440, height: 1200 });
    await shot(browser, "10-registered-restaurants", `${BASE}/super-admin/restaurants`, "superadmin", { width: 1440, height: 1000 });
    await shot(browser, "11-manage-credentials", `${BASE}/super-admin/credentials`, "superadmin", { width: 1440, height: 1000 });
    await shot(browser, "12-contract-management", `${BASE}/super-admin/contracts`, "superadmin", { width: 1440, height: 1000 });
    await shot(browser, "13-activity-logs", `${BASE}/super-admin/logs`, "superadmin", { width: 1440, height: 1000 });
    await shot(browser, "14-account-security", `${BASE}/super-admin/account`, "superadmin", { width: 1440, height: 1000 });
  } finally {
    await browser.close();
  }
  console.log("done");
}

main().catch((error) => {
  console.error("screenshot script failed:", error);
  process.exitCode = 1;
});
