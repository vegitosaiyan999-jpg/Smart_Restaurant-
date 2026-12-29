# Phase 0 — Existing Project Audit & Implementation Preparation

**Project:** Smart Restaurant OS (multi-restaurant QR restaurant management system)
**Date:** 2026-12-28
**Phase scope:** Audit & planning only — **no implementation changes made.**

---

## Key headline finding

The project is **not** primarily a static frontend. It is already a **working, multi-tenant SaaS** built on Next.js 15 (App Router) + PostgreSQL/Prisma + Socket.io, with restaurant isolation, role-based auth, a Super Admin console, and real-time kitchen/order flows. The single biggest practical blocker to calling it "live" is that **the PostgreSQL database it expects is not currently connected** (see §2). Most of the "missing backend" work is therefore already done in code; the priority is making the database reachable and then hardening/extending it.

---

## 1. Existing project architecture

**Framework & stack**

| Layer | Technology | Version |
| --- | --- | --- |
| Frontend + backend framework | Next.js (App Router, Webpack) | 15.5.31 |
| UI library | React | 19.1.0 |
| Language | TypeScript | 5.7.x |
| Styling | Tailwind CSS | 3.4.x |
| ORM / database | Prisma + PostgreSQL | 6.19.3 |
| Real-time | Socket.io (server + client) | 4.8.x |
| Client state | Zustand | 5.0.x |
| UI primitives | Radix UI (dialog, label, select, slot, switch, tabs) + shadcn-style components | — |
| Validation | Zod | 3.25.x |
| Auth | bcryptjs (passwords) + jose (JWT) | — |
| Charts / images / QR / PDF | Recharts, sharp (WebP), qrcode, pdf-lib | — |

**Project structure**

```
app/                  → App Router pages + API route handlers (route.ts)
  api/                → 48 REST endpoints (auth, menu, orders, payments, kds,
                        tables, analytics, reviews, service-request, staff,
                        settings, logs, verify, cron, super-admin)
  dashboard/ owner/ manager/ kds/ login/ m/ track/ super-admin/
components/           → shared UI (button, badge, card, input, label, dialog,
                        sheet, tabs, switch, skeleton, separator, brand-mark)
lib/                  → 37 modules: auth, api, db, tenancy, jwt, orders,
                        payments, pricing, discounts, tables, kds-offline,
                        automation, notifications, razorpay, printer, etc.
server/realtime.ts    → standalone Socket.io server (port 3001)
stores/cart-store.ts  → Zustand cart store
prisma/               → schema.prisma, seed.ts, 2 migrations
n8n/                  → 3 automation workflow JSONs (order status, low stock,
                        private review)
scripts/              → integration / multitenant / full-UI check scripts
docs/screenshots/     → 14 UI screenshots
```

**Backend/API architecture:** Next.js **API route handlers** (`app/api/**/route.ts`) are the backend — there is no separate Express/Fastify server. A **dedicated Socket.io process** (`server/realtime.ts`, run via `npm run dev` / `start:realtime`) handles real-time KDS/order events and proxies the KDS offline-queue flush back to the order API. Auth is JWT in httpOnly cookies, verified server-side on every request.

**Roles currently modeled:** `OWNER`, `MANAGER`, `CASHIER`, `KITCHEN` (staff) + a separate `SuperAdmin` model (platform-level, independent of any tenant).

---

## 2. Existing database condition

**Schema:** Complete and multi-tenant-ready. 18 models in `prisma/schema.prisma`:

- `Restaurant` (tenant root: slug, name, contract dates, status ACTIVE/SUSPENDED/DELETED, currency, timezone, order sequence)
- `RestaurantSettings` (1:1 — tax, delivery, low-stock threshold, geo location + radius, Wi-Fi, printer, WhatsApp, owner PIN hash)
- `Staff`, `DiningTable` (encrypted PIN + hash), `Category`, `MenuItem` (image bytes/mime/dimensions, stock, veg, tags)
- `Order` + `OrderItem` + `OrderStatusHistory` + `Payment`
- `DiscountLog`, `VoidLog`, `ApprovalRequest`, `Review`, `ServiceRequest`
- `AutomationDelivery` (n8n webhook delivery with retries), `VerificationAttempt`, `PrintJob`
- `SuperAdmin` + `ActivityLog` (platform audit trail)

**Isolation:** Every tenant-scoped model carries a `restaurantId` foreign key to `Restaurant` with `onDelete: Cascade`, and composite indexes keyed on `restaurantId`. Tenancy/contract status is enforced **server-side on every request** (`lib/tenancy.ts`, `lib/api.ts`), not just in the UI.

**Migrations:** 2 present — `20261226200656_init` and `20261227071745_multitenant_saas_super_admin`.

**⚠ Current condition — NOT CONNECTED:**

- `.env` → `DATABASE_URL` points to `postgresql://…@localhost:5433/smart_restaurant`.
- A local PostgreSQL (`postgres.exe`) **is** running, but on port **5432**, and the `sro` / `sro_dev_password` credentials are **rejected** there.
- The instance the project expects (port **5433**) is **not running**. Docker is not available on this machine.
- **Net effect:** the schema is fully defined and migration-ready, but **no live database is currently reachable**, so migrations have not been applied and the seed has not been loaded into a running DB.

**Fix required (smallest change):** either (a) start/point a PostgreSQL on the port and credentials in `.env` (create role `sro` + DB `smart_restaurant`), or (b) edit `.env` `DATABASE_URL` to match the already-running server on 5432 and create the `sro` role + `smart_restaurant` database there. Then run `npm run db:migrate` (or `db:deploy`) and `npm run db:seed`.

---

## 3. Existing working features (functional, data-driven)

All confirmed as server/client components backed by API routes + Prisma:

- **Customer ordering** — `/m` and `/m/[slug]` (per-restaurant QR menu): QR scan, table verification (location **or** PIN), live cart (Zustand), server-priced checkout, UPI payment (Razorpay + demo + cash), order tracking at `/track/[id]`.
- **Kitchen display (KDS)** — `/kds`: real-time tickets, three-stage workflow, **offline queue** (IndexedDB via `idb` + localStorage) that survives WiFi drops, flushed via Socket.io `kds:flush` → `/api/kds/sync`.
- **Manager workspace** — `/manager`: tables with PINs, billing, discounts with audit trail, thermal printing with PDF/WhatsApp fallback.
- **Owner dashboard** — `/owner`: live analytics (Recharts), menu CRUD with auto-WebP compression (sharp), reviews, discount approvals, owner-only audit logs.
- **Super Admin console** — `/super-admin/*`: register restaurants (auto slug + QR + 3 staff accounts), suspend/activate/delete, manage credentials with session invalidation, extend contracts, activity logs, account security.
- **Real-time** — Socket.io server pushes order/KDS events; internal `/internal/emit` endpoint guarded by `INTERNAL_API_KEY`.
- **Payments** — Razorpay Dynamic UPI QR + demo mode + cash; webhook handling at `/api/payment/webhook`.
- **Automation** — n8n workflows (order status, low stock, private review) with retry + owner fallback (`/api/cron/automation-retry`).
- **Auth** — staff login/logout/me, super-admin login/logout/me/password, JWT sessions, tokenVersion-based invalidation, bcrypt hashing.

## 4. Existing static features

- **Landing page** `/` (`app/page.tsx`) — marketing/content page (recently rebuilt to be sales-focused for restaurant owners; no backend data).
- **UI primitives** in `components/ui/*` — presentational building blocks (button, badge, card, etc.).
- **Static asset pipeline** — `public/demo/*.webp` food photos, brand mark.

---

## 5. Missing backend components (gaps to close)

1. **Live database connection** — the blocking gap (§2). No reachable PostgreSQL means nothing is persisted yet.
2. **Applied migrations + seed** — migrations exist but haven't been run against a live DB; demo seed not loaded into a running database.
3. **Waiter role** — the requested role set is Owner, Manager, Kitchen, **Waiter**, Super Admin. Current staff roles are OWNER/MANAGER/CASHIER/KITCHEN. There is a `ServiceRequestType.WAITER` but **no dedicated WAITER staff role**. Adding it requires an enum migration + role-aware UI/API guards.
4. **Optional hardening — DB-level row isolation** — isolation is currently enforced in application code (restaurantId scoping). For stronger multi-tenant guarantees, PostgreSQL Row-Level Security (RLS) policies could be added, though this is optional given the app-level enforcement is already consistent.
5. **Production connection pooling** — `.env.example` notes Supabase/Neon/Railway pooled strings; if moving to a managed PG, the connection string and pooling (PgBouncer/Prisma accelerated) should be configured.

---

## 6. Files likely to require modification

| File | Why |
| --- | --- |
| `.env` (and `.env.example`) | Correct `DATABASE_URL` port/credentials so PostgreSQL is reachable |
| `prisma/schema.prisma` | Add `WAITER` to the `Role` enum (if the waiter role is adopted) |
| `prisma/seed.ts` | Optionally seed a waiter account / role mapping |
| `lib/auth.ts`, `lib/api.ts`, `lib/jwt.ts` | Role guards if WAITER is added (allow WAITER on relevant endpoints) |
| `app/manager/page.tsx`, `app/kds/page.tsx`, `app/dashboard/page.tsx` | Surface waiter-appropriate actions if the role is added |
| New migration file (auto-generated) | `prisma migrate dev` will create it when the enum changes |

No existing pages need to be deleted or replaced — the architecture already supports extension.

---

## 7. Recommended implementation order

1. **Restore the database** — fix `DATABASE_URL` (port/credentials), create the `sro` role + `smart_restaurant` DB, run `npm run db:migrate` then `npm run db:seed`. Verify counts via a quick Prisma query.
2. **Verify the running app end-to-end** — start `npm run dev` (web :3000 + realtime :3001), confirm login, customer menu, KDS, owner/manager dashboards, and super-admin all work against the live DB (the existing `scripts/full-ui-check.ts` and `scripts/multitenant-test.ts` can be reused).
3. **Add the Waiter role** — enum migration + role guards + UI/API surfaces, then re-run the multitenant + UI checks.
4. **Harden multi-tenancy (optional)** — consider PostgreSQL RLS policies for defense-in-depth.
5. **Then proceed to the nine feature phases** — each phase should end with the existing test scripts passing so nothing regresses.

*(This order keeps the smallest practical changes first and preserves every existing page.)*

---

## 8. Risks to existing functionality

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Changing `DATABASE_URL` port/credentials | App can't reach DB if wrong | Test the connection with a Prisma query before relying on it |
| Adding `WAITER` to the `Role` enum | Requires a migration; existing rows unaffected (additive) | Additive enum change is safe; run `migrate dev` and re-seed if needed |
| Re-seeding the database | Wipes any existing data | Use `--reset` only when a clean slate is intended; otherwise migrate without reset |
| Realtime server port (3001) conflict | KDS offline-queue flush fails | Ensure only one realtime process runs; `npm run dev` already manages both |
| Demo-mode flags (`NEXT_PUBLIC_DEMO_MODE`, `PAYMENTS_DEMO_MODE`) | Live payments won't trigger if left on | Set both to `false` + add Razorpay keys when going live |

**Lowest-risk path:** the schema and code already support the target architecture, so the recommended Phase 0 exit criteria are simply *a reachable, migrated, seeded database* plus *the Waiter role* — both additive and reversible.

---

## Phase 0 exit criteria (for your approval)

- [ ] PostgreSQL reachable at the configured `DATABASE_URL` (role + database created)
- [ ] Migrations applied (`prisma migrate deploy`/`dev`) and demo seed loaded
- [ ] App verified running end-to-end against the live DB
- [ ] Waiter role decided (adopted → migration planned; not adopted → documented)
- [ ] **No implementation of the nine feature phases yet** — awaiting your approval

> **Awaiting your approval before making any implementation changes.**