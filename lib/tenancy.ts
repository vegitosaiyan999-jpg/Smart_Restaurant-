import type { RestaurantStatus } from "@prisma/client";
import { db } from "./db";

/**
 * Tenancy + contract helpers shared by every protected surface.
 *
 * Restaurant access is decided SERVER-SIDE from the authoritative clock on
 * every request — never from a browser date or a frontend-only check. A
 * restaurant is accessible when its explicit status is ACTIVE and its contract
 * has not lapsed. "Expiring soon" is a derived warning state that is still
 * accessible; "expired", "suspended" and "deleted" are not.
 */

export const EXPIRING_SOON_DAYS = 30;
export const MS_PER_DAY = 86_400_000;

export type DerivedRestaurantStatus =
  | "ACTIVE"
  | "EXPIRING_SOON"
  | "EXPIRED"
  | "SUSPENDED"
  | "DELETED";

export type RestaurantAccessInfo = {
  id: string;
  slug: string;
  name: string;
  status: RestaurantStatus;
  isActive: boolean;
  contractStartDate: Date | null;
  contractExpiryDate: Date | null;
};

export const RESTAURANT_MESSAGES = {
  suspended: "Restaurant temporarily suspended by platform administrator.",
  expired:
    "Your restaurant's subscription has expired. Please contact the platform administrator to restore access.",
  deleted: "This restaurant is no longer available.",
} as const;

/** Derive the effective status from the explicit status + contract dates. */
export function deriveRestaurantStatus(
  info: Pick<RestaurantAccessInfo, "status" | "contractExpiryDate">,
  now: Date = new Date(),
): DerivedRestaurantStatus {
  if (info.status === "DELETED") return "DELETED";
  if (info.status === "SUSPENDED") return "SUSPENDED";
  if (!info.contractExpiryDate) return "ACTIVE";
  const expiry = info.contractExpiryDate;
  if (now.getTime() > expiry.getTime()) return "EXPIRED";
  const daysRemaining = Math.ceil((expiry.getTime() - now.getTime()) / MS_PER_DAY);
  if (daysRemaining <= EXPIRING_SOON_DAYS) return "EXPIRING_SOON";
  return "ACTIVE";
}

/** A restaurant serves customers/staff when active or expiring soon. */
export function isRestaurantAccessible(status: DerivedRestaurantStatus): boolean {
  return status === "ACTIVE" || status === "EXPIRING_SOON";
}

/** Whole days left on the contract (null when no expiry is set). */
export function contractRemainingDays(
  info: Pick<RestaurantAccessInfo, "contractExpiryDate">,
  now: Date = new Date(),
): number | null {
  if (!info.contractExpiryDate) return null;
  return Math.ceil(
    (info.contractExpiryDate.getTime() - now.getTime()) / MS_PER_DAY,
  );
}

/** Human-readable reason an inaccessible restaurant is blocked. */
export function inaccessibilityMessage(status: DerivedRestaurantStatus): string {
  switch (status) {
    case "SUSPENDED":
      return RESTAURANT_MESSAGES.suspended;
    case "EXPIRED":
      return RESTAURANT_MESSAGES.expired;
    case "DELETED":
      return RESTAURANT_MESSAGES.deleted;
    default:
      return "This restaurant is not available.";
  }
}

/**
 * Load a restaurant by id and compute its effective access state. Returns null
 * when the restaurant does not exist. Staff-facing APIs use this to reject
 * expired/suspended/deleted tenants on every protected request.
 */
export async function loadRestaurantAccess(restaurantId: string) {
  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      isActive: true,
      contractStartDate: true,
      contractExpiryDate: true,
    },
  });
  if (!restaurant) return null;
  const derived = deriveRestaurantStatus(restaurant);
  return {
    restaurant,
    derived,
    accessible: isRestaurantAccessible(derived),
    remainingDays: contractRemainingDays(restaurant),
  };
}

/** Load a restaurant by its public slug (QR menu URL) with the same checks. */
export async function loadRestaurantBySlug(slug: string) {
  const restaurant = await db.restaurant.findFirst({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      isActive: true,
      contractStartDate: true,
      contractExpiryDate: true,
    },
  });
  if (!restaurant) return null;
  const derived = deriveRestaurantStatus(restaurant);
  return {
    restaurant,
    derived,
    accessible: isRestaurantAccessible(derived),
    remainingDays: contractRemainingDays(restaurant),
  };
}

/** Normalize a user-picked contract date to the start of that UTC day. */
export function normalizeContractStart(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Normalize a user-picked expiry date to the END of that UTC day (inclusive). */
export function normalizeContractExpiry(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}