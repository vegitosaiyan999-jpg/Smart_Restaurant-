# Phase 5 — Dependency Security & Code Quality Audit Report

Project: Smart Restaurant OS — `C:\Users\JAY THAKKAR\OneDrive\Projects\Demo_restaurant`

A careful dependency security and code-quality audit. No blind dependency upgrades were
performed; every change was assessed for compatibility with Next.js 15, Prisma 6 and the
existing application, and verified with type-checking, the production build and the full test
suites.

Backups taken before touching dependencies: `package.json.pre-audit.bak` and
`package-lock.json.pre-audit.bak`.

---

## 1. Vulnerabilities before and after

### Before — `npm audit` / `npm audit --omit=dev`

`npm audit` reported **8 vulnerabilities (1 moderate, 7 high)** across five packages:

| Package | Severity | Direct / transitive | Prod / dev | Fixed version |
| --- | --- | --- | --- | --- |
| `deepmerge-ts` (<8.0.0) | high | transitive (via `prisma` → `@prisma/config`) | build/dev | `deepmerge-ts@^8` |
| `effect` (≤3.22.0) | high | transitive (via `prisma` → `@prisma/config`) | build/dev | `effect@^3.22.6` |
| `postcss` (≤8.5.22) | high | transitive (bundled by `next`) | prod | `postcss@^8.5.35` |
| `sharp` (≤0.35.5-rc.1) | high | **direct** | prod | `sharp@0.35.6` |
| `zod` (<4.6.6) | high | **direct** | prod | `zod@4.6.7` |

The previous audit's suggested fixes required major upgrades (`prisma@8`, `next@16`), which were
**not** applied (see "Breaking changes avoided").

### After

- `npm audit` → **found 0 vulnerabilities**.
- `npm audit --omit=dev` → **found 0 vulnerabilities**.

### Vulnerabilities remaining

**None.** All eight are resolved.

---

## 2. Dependency upgrades applied

### Direct upgrades (patch/minor or assessed-compatible)

| Package | Before | After | Type |
| --- | --- | --- | --- |
| `sharp` | `^0.34.5` | `^0.35.6` | minor (prod, Next.js image optimization) |
| `zod` | `^3.25.76` | `^4.6.7` | major, but Zod 4 is backward-compatible with 3.25+ usage (prod, API validation) |
| `postcss` (direct devDep) | `^8.4.49` | `^8.5.35` | minor (dev) |

### Transitive fixes via npm `overrides` (no major framework upgrade)

Added an `overrides` block to `package.json` so vulnerable transitive packages are bumped
without forcing a major `prisma`/`next` upgrade:

```json
"overrides": {
  "deepmerge-ts": "^8.0.0",
  "effect": "^3.22.6",
  "postcss": "^8.5.35"
}
```

- `deepmerge-ts@^8` — a small deep-merge utility; the 7→8 major is API-stable for the merge
  function `@prisma/config` uses.
- `effect@^3.22.6` — a **minor** bump within the 3.x line (`@prisma/config` pins `effect`
  3.21.0), so it stays compatible while clearing the ReDoS advisory.
- `postcss@^8.5.35` — a **minor** bump; `next` bundles its own PostCSS, so the override lifts
  it past the advisories without a Next.js major upgrade.

### Linting tooling added (devDependencies)

`eslint@^9`, `eslint-config-next@^15.5.31` (matched to Next 15.5), `@eslint/eslintrc@^3`.

---

## 3. Breaking changes avoided

- **Next.js** stayed at **15.5.31** — no major upgrade (the audit suggested `next@16`).
- **Prisma** stayed at **6.19.3** (`@prisma/client` + `prisma`) — no major upgrade (the audit
  suggested `prisma@8`).
- Transitive vulnerabilities (`deepmerge-ts`, `effect`, `postcss`) were fixed with targeted
  `overrides` instead of forcing major framework upgrades.
- `npm audit fix --force` was **not** run.
- No packages were removed merely to make the audit look clean.

---

## 4. Install-script review

`npm install-scripts ls` flagged four packages with install scripts. Each was inspected and
deemed legitimate, then approved:

| Package | Script | Purpose | Verdict |
| --- | --- | --- | --- |
| `@prisma/client` | postinstall | runs `prisma generate` | legitimate — required for the DB client |
| `@prisma/engines` | postinstall | downloads Prisma query engines | legitimate — required at runtime |
| `esbuild` | postinstall | installs the platform binary | legitimate — required by `tsx` (scripts + realtime server) |
| `prisma` | preinstall | Prisma CLI setup | legitimate |

**`sharp`** (0.35.6) has **no install script** — it ships prebuilt platform binaries through
`optionalDependencies` (`@img/sharp-win32-x64`, etc.), so Next.js image optimization is
preserved without an install script. Prisma generation and Next.js image functionality are both
intact.

---

## 5. TypeScript & linting (strengthened)

Previously the build skipped linting (`next.config.ts` had `eslint.ignoreDuringBuilds: true`
and there was no ESLint config or dependency). Now:

- **ESLint 9 flat config** created (`eslint.config.mjs`) using `next/core-web-vitals` +
  `next/typescript`, with **type-aware** rules enabled (`parserOptions.project`).
- Targeted rules added (not global disables): `@typescript-eslint/no-floating-promises`
  (error), `@typescript-eslint/no-explicit-any` (warn), and `no-unused-vars` honoring the
  `_`-prefix convention.
- **Linting enabled during builds**: `next.config.ts` now sets
  `eslint: { ignoreDuringBuilds: false }`.
- `images.remotePatterns` added so `next/image` accepts the app's external image sources.
- `lint` script added (`eslint .`).

**Issues found and fixed (no important rules disabled):**

- 12 **errors**: `<a>` → `<Link>` for internal navigation; unescaped apostrophes
  (`react/no-unescaped-entities`) across 4 files; an unawaited promise in the realtime server
  shutdown (`void io.close(...)`); scratch `.tmp/**` excluded from linting.
- 30 **warnings**: removed unused imports/variables (icons, types, helpers) across ~12 files;
  fixed a `react-hooks/exhaustive-deps` missing dependency; named the anonymous PostCSS default
  export; removed a stale `eslint-disable` directive; replaced `<img>` with `next/image`
  `<Image>` in 3 files.

**Results:** `npm run lint` → **0 errors, 0 warnings**. `npx tsc --noEmit` → clean.

---

## 6. Test quality review (improved)

Reviewed the integration and multi-tenant suites and strengthened weak assertions so they fail
when the application is actually insecure:

- **Wrong-PIN**: the assertion previously accepted both `401` and `200`. Now it uses a PIN
  guaranteed to differ from the table's PIN and asserts a strict `401`.
- **Server-side price calculation**: the expected subtotal was computed then discarded
  (`void`). Now the order subtotal is asserted against **menu price × quantity**, the tax
  against the restaurant's **tax rate**, and total = subtotal + tax.
- Added a `paymentId` presence assertion in the payment flow.
- Authorization failures, tenant isolation, session invalidation and realtime event delivery
  are already exercised by the existing suites (verified below).

---

## 7. Final verification results

All checks run against the isolated **test** database (`smart_restaurant_test`) — never the main
production database.

| Check | Command | Result |
| --- | --- | --- |
| Prisma schema | `npx prisma validate` | **valid** |
| TypeScript | `npx tsc --noEmit` | **clean (exit 0)** |
| Lint | `npm run lint` | **0 errors, 0 warnings** |
| Integration | `npm run test:integration` | **48 passed** |
| Multi-tenant | `npm run test:multitenant` | **51 passed, 0 failed** |
| Realtime | `npm run test:realtime` | **15 passed, 0 failed** |
| Auth lifecycle | `npm run test:auth` | **26 passed, 0 failed** |
| Tenant isolation | `npm run test:isolation` | **30 passed, 0 failed** |
| Playwright E2E | `npx playwright test` | **94 passed** (desktop + mobile) |
| Production build | `npm run build` | **green (exit 0)** |
| Audit (all) | `npm audit` | **0 vulnerabilities** |
| Audit (prod) | `npm audit --omit=dev` | **0 vulnerabilities** |

> Note: the auth-lifecycle and isolation suites create their own fixtures via Prisma, so they
> were run with `DATABASE_URL` pointed at the test database to match the server under test.

---

## 8. Issues requiring manual approval / awareness

No blocking issues. Items flagged for awareness (none required the Next.js/Prisma major upgrades
that would have needed explicit approval):

- **`zod` 3 → 4** is a major-version bump. It was applied because Zod 4 is backward-compatible
  with the 3.25+ schema API the app uses, and it was verified (tsc, build, and all test suites
  pass). Revert to `^3.25` only if a Zod 4 incompatibility surfaces later.
- **`deepmerge-ts` 7 → 8** (via override) is a major bump for a transitive dependency. It is a
  small, API-stable merge utility; Prisma generate/migrate and the build were verified working.
- **`postcss` override** lifts Next's bundled PostCSS to 8.5.x (minor) — low risk.

### Recommended follow-ups (optional, not blocking)

- Consider a future, separately-assessed upgrade to **Next.js 16** and **Prisma 8** when their
  breaking changes can be evaluated on their own merits.
- The permissive `images.remotePatterns: [{ protocol: "https", hostname: "**" }]` can be narrowed
  to the specific image hosts the app uses if desired.