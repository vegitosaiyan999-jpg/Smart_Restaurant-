# Phase 3 — Staff Auth, Logout & Session Lifecycle

**Project:** Smart Restaurant OS (multi-restaurant QR restaurant management system)
**Date:** 2026-12-29
**Phase scope:** Staff authentication hardening — visible logout, server-side session
invalidation, and an automated lifecycle test suite. **No new auth system was
introduced; the existing JWT/cookie staff session model was extended.**

---

## Headline outcome

Staff sessions now have a **visible, working logout** on every staff surface, and
**session invalidation is enforced server-side** (not merely by deleting a
localStorage token). A revoked, deactivated, password-reset, role-changed, or
expired/suspended/deleted-tenant session is rejected by the API on its next
request. All five test suites pass and the production build is green.

---

## 1. What was implemented

### 1.1 Visible logout for staff
A reusable client component `StaffLogoutButton` was added and wired into the four
staff surfaces. It:

1. `POST`s to the existing `/api/auth/logout` endpoint.
2. Clears the client-side staff token (`storeToken(null)` in `lib/client-api.ts`).
3. Removes the `sro_token` key from `sessionStorage`.
4. Redirects to `/login`.

It is resilient: even if the network call fails, local state is cleared and the
user is signed out client-side. The surrounding page component owns the staff
Socket.IO connection, which disconnects on unmount during the redirect, and the
cleared token prevents a stale token from reconnecting.

### 1.2 Server-side session invalidation
Logout no longer just clears the cookie — it **invalidates the token server-side**
by bumping the staff member's `tokenVersion`. Any token carrying the previous
version is rejected by `optionalStaff`/`requireStaff` immediately.

Login now embeds the account's current `tokenVersion` into the JWT (`ver` claim),
so a freshly issued token always matches the authoritative version.

### 1.3 Session lifecycle enforcement points
| Event | Mechanism | Result on next request |
| --- | --- | --- |
| Logout | `tokenVersion` incremented in `/api/auth/logout` | Old token rejected (401) |
| Staff deactivation (`isActive = false`) | `optionalStaff` checks `isActive` | Rejected (401) |
| Password reset | `tokenVersion` incremented in `PATCH /api/staff/[id]` | Old tokens rejected (401) |
| Explicit `tokenVersion` bump | Version mismatch in `optionalStaff` | Old token rejected (401) |
| Role change | DB is authoritative; token re-read per request | New role reflected |
| Restaurant suspended / expired / deleted | `requireStaff` + `deriveRestaurantStatus` | Rejected (403) |
| JWT expiry (12h) | `jose` expiration | Rejected (401) |

### 1.4 Client token bootstrap hardened
`ensureStaffToken()` in `lib/client-api.ts` now **always validates the stored token
server-side** via `/api/auth/me`. On a 401 it clears the stored token; only a
network error falls back to the stored token. This prevents revoked or inactive
users from being silently restored from a stale token.

---

## 2. Files changed

| File | Change |
| --- | --- |
| `components/staff-logout-button.tsx` | **New.** Reusable logout button (client). |
| `app/dashboard/page.tsx` | Wired `StaffLogoutButton` into the header. |
| `app/owner/owner-dashboard.tsx` | Wired `StaffLogoutButton` into the header. |
| `app/manager/manager-workspace.tsx` | Wired `StaffLogoutButton` into the header. |
| `app/kds/kds-board.tsx` | Wired `StaffLogoutButton` into the header. |
| `app/api/auth/login/route.ts` | Pass `tokenVersion` into `signStaffToken`. |
| `app/api/auth/logout/route.ts` | Invalidate the session server-side (bump `tokenVersion`) before clearing the cookie. |
| `app/api/staff/[id]/route.ts` | Bump `tokenVersion` when a password is reset. |
| `lib/client-api.ts` | `ensureStaffToken()` validates the stored token via `/api/auth/me`. |
| `scripts/auth-lifecycle-test.ts` | **New.** Auth/session-lifecycle test suite. |
| `package.json` | Added `test:auth` script. |

**Untouched (deliberately):** the Super Admin session/logout path
(`app/super-admin/(panel)/super-admin-shell.tsx`, `sro_super_token` cookie) remains
separate from staff sessions and was not modified.

---

## 3. Tests executed & results

| Suite | Command | Result |
| --- | --- | --- |
| Auth lifecycle | `npm run test:auth` | **26 / 26 pass** |
| Integration | `npm run test:integration` | **47 / 47 pass** |
| Multitenant | `npm run test:multitenant` | **51 / 51 pass** |
| Realtime security | `npm run test:realtime` | **15 / 15 pass** |
| Multitenant isolation | `npm run test:isolation` | **30 / 30 pass** |
| Type check | `npx tsc --noEmit` | **Clean** |
| Production build | `npm run build` | **Green** |

The auth suite (`scripts/auth-lifecycle-test.ts`) covers, for each of the four
staff roles (Owner, Manager, Cashier, Kitchen): successful login with a token,
an authenticated `/api/auth/me`, logout, and a rejected session after logout. It
additionally verifies deactivation, `tokenVersion` invalidation, role-change
reflection, and rejection of suspended / expired-contract / deleted restaurants.

---

## 4. Constraints honored

- **Auth system not rebuilt** — the existing `bcryptjs` + `jose` JWT/cookie model
  was extended, not replaced.
- **Staff and Super Admin sessions kept separate** — distinct cookies
  (`sro_token` vs `sro_super_token`), token types (`staff` vs `superadmin`), and
  helpers (`requireStaff` vs `requireSuperAdmin`). Super Admin logout was not
  changed.
- **Server rejects revoked tokens** — invalidation is enforced in `optionalStaff`
  / `requireStaff` via `tokenVersion`, `isActive`, and derived tenant status, not
  by client-side storage deletion alone.
- **Tests do not reset/truncate the main DB** — the auth suite creates and then
  deletes its own fixture rows (`deleteMany` in both the success and failure
  paths).

---

## 5. Remaining problems / notes

1. **Logout invalidates all of a staff member's sessions.** Bumping
   `tokenVersion` on logout signs out every device for that account, not just the
   current one. This is a deliberate, simple tradeoff; a per-session blocklist
   (e.g. a `sessionId`/JTI claim with a revocation store) would be needed for
   single-device logout if that becomes a requirement.
2. **Login does not pre-check tenant status.** `/api/auth/login` returns 200 for a
   suspended/expired/deleted restaurant; the 403 is enforced on the first
   protected request via `requireStaff`. Acceptable, but surfacing the restriction
   at login time would give clearer UX.
3. **Test fixtures live in the main database.** The auth suite runs against the
   primary DB (it creates and cleans up its own rows). If suite isolation becomes
   a concern, point it at `smart_restaurant_test` as the Phase 2 isolation tests do.
4. **No automated UI assertion for the logout button.** The button's presence and
   build are verified (compile + render path), but there is no Playwright/E2E
   assertion yet that clicking it redirects to `/login`. `test:e2e` (Playwright) is
   available if a follow-up wants to add that.

---

## 6. Suggested next phase (not started)

Phase 4 candidates, pending direction: E2E coverage for the logout flow, per-session
revocation, login-time tenant-status surfacing, and moving auth fixtures to the
isolated test database.