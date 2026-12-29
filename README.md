# 🚀 Smart Restaurant OS

A production-ready, real-time Restaurant Management System covering **customer ordering, kitchen display, manager billing, owner analytics, and WhatsApp automation** — built with Next.js (App Router), PostgreSQL + Prisma, and Socket.io.

The platform is **multi-tenant SaaS**: every restaurant is an isolated tenant with its own staff, menu, tables, and orders, managed through a private **Super Admin** console that registers restaurants, issues credentials, tracks contracts, and audits activity.

> **Demo restaurant:** *Spice Route Kitchen* — seeded with a full menu, 8 tables, staff accounts, and a week of sales history.

---

## ✨ What's inside

| Surface | What it does | Where |
| --- | --- | --- |
| **Customer ordering** | QR-driven menu, table verification (location or PIN), live cart, server-priced checkout, UPI payment, live order tracking | `/m`, `/track/[id]` |
| **Kitchen display (KDS)** | Real-time tickets, three-stage workflow, **offline queue** in IndexedDB + localStorage that survives WiFi drops | `/kds` |
| **Manager workspace** | Tables with PINs, billing, discounts with audit trail, thermal printing **with PDF/WhatsApp fallback** | `/manager` |
| **Owner dashboard** | Live analytics, menu CRUD with auto WebP compression, reviews, discount approvals, owner-only audit logs | `/owner` |
| **Automation** | n8n workflows → Meta Cloud API (WhatsApp) + Google Sheets, with retry + owner fallback | `n8n/*.workflow.json` |
| **Super Admin console** | Private platform console: register restaurants (auto slug + QR + 3 staff accounts), suspend/activate, manage credentials, extend contracts, activity log | `/super-admin` |

---

## 🛠️ Tech stack

- **Frontend:** Next.js 15 (App Router), Tailwind CSS, Radix UI primitives, Zustand, Socket.io-client, Recharts
- **Backend:** Next.js API routes + a dedicated Socket.io realtime server (`server/realtime.ts`)
- **Database:** PostgreSQL via Prisma ORM
- **Payments:** Razorpay Dynamic UPI QR (demo mode included)
- **Automation:** n8n + Meta Cloud API + Google Sheets
- **Images:** `sharp` — auto WebP compression, max 800px wide

---

## 🚀 Quick start

### 1. Prerequisites
- Node.js 18.18+ (tested on Node 26)
- A PostgreSQL database (local, Supabase, or Neon)

### 2. Install & configure

```bash
npm install
cp .env.example .env    # then edit DATABASE_URL and the secrets
```

Required environment variables (see `.env.example` for the full list):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Signs staff/session JWTs and encrypts table PINs (min 24 chars) |
| `INTERNAL_API_KEY` | Shared secret between API routes and the realtime server |
| `CRON_SECRET` | Protects the automation-retry cron endpoint |
| `NEXT_PUBLIC_APP_URL` | Public base URL — used to build customer QR menu links (`{url}/m/{slug}`) |
| `NEXT_PUBLIC_SOCKET_URL` | Realtime server URL (default `http://localhost:3001`) |
| `N8N_WEBHOOK_BASE_URL` | Base URL of your n8n webhooks (optional) |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Live payments (optional; demo mode works without) |

### 3. Set up the database

```bash
npm run db:migrate    # creates the schema (prisma migrate dev)
npm run db:seed       # seeds Spice Route Kitchen demo data
```

Re-seed from scratch any time with `npx tsx prisma/seed.ts --reset`.

### 4. Run

```bash
npm run dev           # Next.js on :3000 + Socket.io on :3001
```

Open **http://localhost:3000** — the landing page links to the customer menu (`/m`) and staff sign-in (`/login`).

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Owner | `owner@spiceroute.test` | `Owner@123` |
| Manager | `manager@spiceroute.test` | `Manager@123` |
| Cashier | `cashier@spiceroute.test` | `Cashier@123` |
| Kitchen | `kitchen@spiceroute.test` | `Kitchen@123` |
| Super Admin | `superadmin@restaurantos.test` | `SuperAdmin@123` (sign in at `/super-admin/login`) |

The owner PIN for >15% discount override is **2468**. Table PINs are shown on the manager/owner dashboards and regenerate on **Start shift**.

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Next.js (App Router)                                        │
│  ├─ app/            pages + route handlers                   │
│  │   ├─ m/          customer menu + cart + verification      │
│  │   ├─ track/[id]/ live order tracking                      │
│  │   ├─ kds/        kitchen display (offline-capable)        │
│  │   ├─ manager/    tables + billing + discounts + printing  │
│  │   ├─ owner/      analytics + menu + reviews + approvals   │
│  │   ├─ super-admin/ platform console (login + panel pages)  │
│  │   └─ api/        REST endpoints (see below)               │
│  ├─ lib/            domain logic (pricing, orders, images…)  │
│  ├─ stores/         Zustand cart store                       │
│  └─ components/ui/  Radix-based UI primitives                │
├─────────────────────────────────────────────────────────────┤
│  server/realtime.ts   Socket.io server (:3001)               │
│    └─ rooms: staff, owners, kds, order:<id>                  │
├─────────────────────────────────────────────────────────────┤
│  PostgreSQL (Prisma ORM)                                     │
│    restaurants, staff, super_admins, activity_logs, orders,  │
│    menu_items, tables, discount_logs, void_logs,             │
│    approval_requests, reviews, payments, automation_deliveries│
└─────────────────────────────────────────────────────────────┘
         │  outbox pattern (automation_deliveries)
         ▼
   n8n webhooks → Meta Cloud API (WhatsApp) + Google Sheets
```

### Key design decisions

- **Server-side pricing.** The client only sends menu-item IDs and quantities. Subtotal, discount, tax, delivery, and total are always recomputed from the database on order creation — the frontend can never tamper with totals.
- **Outbox pattern for automation.** Every webhook event is written to `automation_deliveries` inside the request, then delivered after the response. If n8n fails, a cron endpoint (`/api/cron/automation-retry`) retries once a minute; on second failure the row is marked `FAILED` for owner visibility.
- **Idempotency everywhere.** Orders accept an `idempotencyKey`; KDS status transitions carry a `clientActionId`; payments flip a pending order exactly once. Retries and offline replays never duplicate work.
- **Realtime without a hard dependency.** Pages poll and revalidate independently, so the app keeps working even if the Socket.io server is down.

---

## 🔌 API reference

### Auth & staff
| Method | Endpoint | Notes |
| --- | --- | --- |
| POST | `/api/auth/login` | Returns JWT + sets httpOnly cookie, role-based redirect |
| POST | `/api/auth/logout` | Clears the session cookie |
| GET | `/api/auth/me` | Current staff + fresh token for Socket.io |
| GET | `/api/staff` | Owner/Manager |
| POST | `/api/staff` | Owner adds staff |
| PATCH | `/api/staff/[id]` | Owner edits role/password/active |

### Customer / public (Phase 1)
| Method | Endpoint | Notes |
| --- | --- | --- |
| GET | `/api/menu/:slug` | Categories & available items (filters `is_available`) |
| POST | `/api/verify/location` | 150m radius check against restaurant coords |
| POST | `/api/verify/pin` | Validates Table ID + 4-digit PIN (rate-limited) |
| POST | `/api/orders` | Creates order, validates session, **server prices it** |
| GET | `/api/orders` | Staff list (active/today/all) |
| GET | `/api/orders/[id]` | Public tracking (tracking token or staff) |
| POST | `/api/service-request` | Call Waiter / Bill / WiFi |
| POST | `/api/reviews` | 1–3 star reviews are private + trigger owner alert |

### Kitchen / KDS (Phase 2)
| Method | Endpoint | Notes |
| --- | --- | --- |
| GET | `/api/kds/orders` | Active orders for the KDS |
| PATCH | `/api/orders/[id]/status` | PLACED → PREPARING → READY → SERVED |
| POST | `/api/kds/sync` | Flushes the offline queue (idempotent) |

### Manager / cashier (Phase 3)
| Method | Endpoint | Notes |
| --- | --- | --- |
| GET | `/api/tables` | All tables, status, PINs |
| POST | `/api/tables` | Add a table |
| PATCH | `/api/tables/shift-start` | Activate tables, regenerate PINs |
| PATCH | `/api/tables/[id]` | Edit / delete a table |
| POST | `/api/orders/[id]/discount` | Applies discount, logs reason, >15% rule |
| POST | `/api/orders/[id]/approval-request` | Request owner approval for >15% |
| POST | `/api/orders/[id]/void` | Void unpaid order, restores stock, logs |
| POST | `/api/orders/[id]/print` | ESC/POS print with PDF/WhatsApp fallback |
| GET | `/api/orders/[id]/receipt` | PDF bill |

### Payments
| Method | Endpoint | Notes |
| --- | --- | --- |
| POST | `/api/payment/initiate` | Razorpay Dynamic UPI QR (or demo QR) |
| POST | `/api/payment/demo-confirm` | Demo-mode confirmation |
| POST | `/api/payment/cash` | Cashier marks cash paid |
| POST | `/api/payment/webhook` | Razorpay callback → PAID → WhatsApp receipt |

### Owner / admin (Phase 4)
| Method | Endpoint | Notes |
| --- | --- | --- |
| GET | `/api/analytics/dashboard` | Live stats, sales, top items (today/7d/30d) |
| GET | `/api/menu/categories` | Owner menu tree |
| POST | `/api/menu/categories` | Add category |
| PATCH | `/api/menu/categories/[id]` | Edit category |
| POST | `/api/menu/items` | Add item (auto WebP compression) |
| PATCH | `/api/menu/items/[id]` | Edit item |
| DELETE | `/api/menu/items/[id]` | Delete item |
| PATCH | `/api/menu/items/[id]/stock` | Update stock → low-stock alert |
| GET | `/api/menu/images/[id]` | Serves DB-backed WebP uploads |
| PATCH | `/api/reviews/[id]/action` | Owner marks recovery action |
| GET | `/api/approvals` | Pending discount approvals |
| PATCH | `/api/approvals/[id]` | Approve / reject |
| GET | `/api/settings` | Restaurant settings |
| PATCH | `/api/settings` | Update tax, delivery, radius, printer, etc. |
| GET | `/api/logs` | Owner-only discount/void/automation audit |
| GET | `/api/cron/automation-retry` | Cron endpoint (Bearer `CRON_SECRET`) |

### Super Admin (platform)
| Method | Endpoint | Notes |
| --- | --- | --- |
| POST | `/api/super-admin/auth/login` | Rate-limited (10/15 min per IP); sets `sro_super_token` cookie |
| POST | `/api/super-admin/auth/logout` | Clears the super-admin cookie |
| GET | `/api/super-admin/auth/me` | Current super admin |
| POST | `/api/super-admin/auth/password` | Change password — bumps `tokenVersion`, invalidates all sessions |
| GET | `/api/super-admin/stats` | Platform-wide counts + contract-expiry warnings |
| GET | `/api/super-admin/restaurants` | List tenants (filter: all/active/expiring-soon/expired/suspended/deleted + search) |
| POST | `/api/super-admin/restaurants` | Register tenant — transactional: restaurant + settings + 3 staff accounts + activity log |
| GET / PATCH / DELETE | `/api/super-admin/restaurants/[id]` | Read / edit / soft-archive a tenant |
| PATCH | `/api/super-admin/restaurants/[id]/status` | Suspend / activate (activate blocked with 409 if contract expired) |
| PATCH | `/api/super-admin/restaurants/[id]/contract` | Extend or change contract dates |
| GET | `/api/super-admin/restaurants/[id]/credentials` | Per-restaurant staff accounts with session state |
| PATCH | `/api/super-admin/restaurants/[id]/credentials/[staffId]` | Reset/generate password, change email, toggle active, revoke sessions |
| GET | `/api/super-admin/restaurants/[id]/qr` | Menu QR code (data URL) + stable `menuUrl` |
| GET | `/api/super-admin/logs` | Platform activity trail (filter by restaurant) |

---

## 🤖 Automation (n8n)

Three importable workflows live in [`n8n/`](./n8n):

1. **`order-status-change.workflow.json`** — upserts the Live Orders sheet, appends to the Full Log sheet, and sends the WhatsApp template (`order_confirmed` / `order_ready` / `receipt`). On Meta API failure it waits 1 minute, retries once, then alerts the owner via Telegram.
2. **`low-stock-alert.workflow.json`** — WhatsApps the owner when an item drops to/below its threshold.
3. **`private-review.workflow.json`** — WhatsApps the owner when a 1–3 star review arrives.

**To connect:**
1. Set `N8N_WEBHOOK_BASE_URL` (e.g. `https://your-n8n.example.com/webhook`) so the backend can reach the three webhooks.
2. Import the three JSON files into n8n, replace the `YOUR_*` placeholders (sheet IDs, phone number ID, Telegram token), and attach credentials.
3. Activate the workflows.

The backend's `automation_deliveries` outbox guarantees at-least-once delivery and records every attempt for the owner's Logs tab.

---

## 🧪 Verification

```bash
npm run typecheck        # tsc --noEmit
npm run build            # production build
npm run test:integration # 47 end-to-end API checks against a running server
npm run test:multitenant # 51 multi-tenant + super-admin acceptance checks
npx tsx scripts/full-ui-check.ts # DOM render check of all 14 pages (dev server must be running)
```

The integration test (`scripts/integration-test.ts`) covers all four roles, menu retrieval, PIN + location verification, server-side pricing, idempotent orders, KDS transitions, offline replay, discounts (≤15% and >15% with owner PIN/approval), demo + cash payments, voids with stock restoration, private reviews, analytics, owner-only audit logs, and RBAC enforcement.

The multi-tenant test (`scripts/multitenant-test.ts`) covers tenant isolation, contract-status derivation (ACTIVE / EXPIRING_SOON / EXPIRED / SUSPENDED), super-admin registration of a new restaurant with unique slug + credentials, suspend/activate, contract extension, credential resets with session revocation, soft-archive preserving records, QR slug stability, activity logging, and super-admin privacy (staff/customer accounts cannot reach the console).

---

## 📁 Project structure

```
app/                  Next.js App Router pages + API routes
  api/                REST endpoints (auth, menu, orders, kds, payments, owner)
  m/                  customer menu, cart, verification, success
  track/[id]/         live order tracking
  kds/                kitchen display + offline board
  manager/            manager workspace
  owner/              owner dashboard
  login/              staff sign-in
  super-admin/        platform console (login + panel pages)
components/ui/        Radix-based UI primitives (button, card, dialog, tabs…)
lib/                  domain logic
  db.ts               Prisma client
  jwt.ts              token sign/verify
  crypto.ts           PIN hashing/encryption
  money.ts            decimal money helpers
  pricing.ts          delivery fee rules
  orders.ts           order creation + status transitions + payment
  discounts.ts        discount rules + >15% approval
  approvals.ts        approval decision flow
  payments.ts         Razorpay + demo payment initiation
  razorpay.ts         Razorpay QR client
  image.ts            WebP optimization pipeline
  cloudinary.ts       optional Cloudinary storage
  printer.ts          ESC/POS receipt builder + network sender
  receipt-pdf.ts      PDF bill fallback
  print-service.ts    print attempt + fallback URLs
  automation.ts       outbox + dispatch + retry
  realtime.ts         emit helper for the Socket.io server
  notifications.ts    low-stock + private-review alerts
  analytics.ts        dashboard aggregation
  kds-offline.ts      IndexedDB cache + localStorage queue
  serializers.ts      DTO mappers
  tenancy.ts          restaurant status derivation + access rules
  rate-limit.ts       fixed-window in-memory rate limiter
  super-admin.ts      slug/password generation + activity logging
  super-admin-client.ts  browser fetch helper for super-admin APIs
n8n/                  importable automation workflows
prisma/
  schema.prisma       full PostgreSQL schema
  seed.ts             demo data seeder
server/realtime.ts    Socket.io realtime server
stores/cart-store.ts  Zustand cart
scripts/              integration test + asset helpers
```

---

## 🔐 Security notes

- Staff JWTs are signed with `JWT_SECRET` and also stored in an httpOnly cookie.
- Table PINs are **encrypted at rest** (AES-256-GCM) and **hashed** (HMAC-SHA256) so a database dump can't brute-force them offline.
- PIN verification is rate-limited (8 failures / 15 min per table+IP).
- Customer IPs are hashed before storage.
- Razorpay webhooks verify the `x-razorpay-signature` HMAC before any database work.
- Discounts, voids, and approvals are logged with staff ID + mandatory reason; the audit feed is owner-only.
- **Super Admin is a separate identity** (`SuperAdmin` model) with its own httpOnly cookie (`sro_super_token`); staff and customer sessions can never reach the console.
- Super-admin login is rate-limited (10 attempts / 15 min per IP). Changing the password bumps `tokenVersion`, which invalidates every issued session for that admin (and the same mechanism revokes individual restaurant-staff sessions).
- Tenant status is derived **server-side** from contract dates (ACTIVE / EXPIRING_SOON ≤30 days / EXPIRED) plus an explicit SUSPENDED flag; suspended or expired restaurants are blocked from menus, orders, payments, and staff pages with clear messages.
- Restaurant deletion is a **soft archive** — orders, menu, staff, and logs are preserved; QR slugs are never reused, so printed menu links keep working across renewals and re-registrations.

---

## 📄 License

Demo/educational build. Menu photography credits are in [`public/demo/CREDITS.md`](./public/demo/CREDITS.md) (Wikimedia Commons, various licenses).
