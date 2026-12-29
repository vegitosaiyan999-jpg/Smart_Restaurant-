import "dotenv/config";

/**
 * Resolve the database URL used by the Playwright E2E suite.
 *
 * Browser tests must NEVER point at the main database. We derive the isolated
 * E2E database from the existing DATABASE_URL so no password is hardcoded in
 * source. An explicit E2E_DATABASE_URL always wins.
 */
export function e2eDatabaseUrl(): string {
  const explicit = process.env.E2E_DATABASE_URL;
  if (explicit && explicit.trim()) return explicit.trim();

  const base = process.env.DATABASE_URL;
  if (!base || !base.trim()) {
    throw new Error(
      "E2E tests require DATABASE_URL (or E2E_DATABASE_URL) to derive the isolated test database.",
    );
  }

  // Swap the database name in the connection string, preserving user/password/host.
  const url = base.trim();
  if (url.includes("/smart_restaurant_test")) return url;
  return url.replace(/\/[^/?]+(?=[?#]|$)/, "/smart_restaurant_test");
}

/** Base URL the E2E web server listens on (must match playwright.config.ts). */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3200);
export const E2E_BASE_URL =
  process.env.E2E_BASE_URL ?? `http://127.0.0.1:${E2E_PORT}`;