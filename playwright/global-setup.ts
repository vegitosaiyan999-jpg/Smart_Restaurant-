import { execSync } from "node:child_process";
import { e2eDatabaseUrl } from "./test-db";

/**
 * Global setup for the E2E suite: make sure the ISOLATED test database has the
 * demo fixture (Spice Route Kitchen + 4 staff roles + Super Admin) before any
 * browser test runs. The main database is never touched.
 */
export default function globalSetup() {
  const url = e2eDatabaseUrl();
  const env = { ...process.env, DATABASE_URL: url };

  // Ensure the schema exists on the isolated database (idempotent).
  try {
    execSync("npx prisma migrate deploy", { env, stdio: "ignore" });
  } catch {
    // Non-fatal: the database may already be migrated. The seed below will
    // surface a real schema problem if one exists.
  }

  // Seed demo data. Reset by default so every run starts from a known state;
  // set E2E_RESET_DB=false to keep existing fixture data.
  const resetFlag = process.env.E2E_RESET_DB === "false" ? "" : " --reset";
  execSync(`npx tsx prisma/seed.ts${resetFlag}`, { env, stdio: "inherit" });
}