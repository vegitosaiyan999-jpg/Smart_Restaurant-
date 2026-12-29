import { randomBytes } from "node:crypto";
import type { Prisma, RestaurantStatus } from "@prisma/client";
import { db } from "./db";
import {
  contractRemainingDays,
  deriveRestaurantStatus,
  type DerivedRestaurantStatus,
} from "./tenancy";

/** Turn a restaurant name into a URL-safe slug base. */
export function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60) || "restaurant";
}

/**
 * Generate a slug that is unique across ALL restaurants (including archived
 * ones), so a deleted restaurant's QR URL is never handed to a new tenant.
 */
export async function generateUniqueSlug(name: string): Promise<string> {
  const base = slugifyName(name);
  let candidate = base;
  let suffix = 2;
  // Loop until free; collisions are rare but possible for common names.
  while (true) {
    const existing = await db.restaurant.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
    candidate = `${base}-${suffix}`.slice(0, 70);
    suffix += 1;
    if (suffix > 200) {
      // Extremely defensive fallback: append a short random token.
      return `${base}-${randomBytes(3).toString("hex")}`;
    }
  }
}

/** Cryptographically-random password for dashboard credentials. */
export function generateSecurePassword(length = 14): string {
  const sets = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ", // no ambiguous chars
    "abcdefghijkmnpqrstuvwxyz",
    "23456789",
    "!@#$%&*",
  ];
  const all = sets.join("");
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    // Guarantee at least one char from each character class up front.
    if (i < sets.length) {
      const set = sets[i]!;
      out += set[bytes[i]! % set.length];
    } else {
      out += all[bytes[i]! % all.length];
    }
  }
  // Shuffle so the guaranteed chars aren't always first.
  const shuffled = randomBytes(length);
  const chars = out.split("");
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffled[i]! % (i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

/** Random 4-digit owner PIN for discount overrides. */
export function generateOwnerPin(): string {
  return randomBytes(2).readUInt16BE(0).toString().padStart(4, "0").slice(0, 4);
}

/** Record a Super Admin action in the activity trail. */
export async function logActivity(input: {
  adminUserId?: string | null;
  restaurantId?: string | null;
  action: string;
  description: string;
}): Promise<void> {
  await db.activityLog.create({
    data: {
      adminUserId: input.adminUserId ?? null,
      restaurantId: input.restaurantId ?? null,
      action: input.action,
      description: input.description,
    },
  });
}

export type RestaurantAdminDTO = {
  id: string;
  slug: string;
  name: string;
  ownerName: string | null;
  address: string;
  city: string | null;
  state: string | null;
  pincode: string | null;
  phone: string;
  email: string | null;
  contractStartDate: string | null;
  contractExpiryDate: string | null;
  status: RestaurantStatus;
  derivedStatus: DerivedRestaurantStatus;
  remainingDays: number | null;
  isActive: boolean;
  menuUrl: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  _counts?: {
    staff: number;
    menuItems: number;
    orders: number;
    tables: number;
  };
};

type RestaurantForAdmin = Prisma.RestaurantGetPayload<{
  include: {
    _count: { select: { staff: true; menuItems: true; orders: true; tables: true } };
  };
}>;

export function serializeRestaurantAdmin(
  restaurant: RestaurantForAdmin,
): RestaurantAdminDTO {
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  return {
    id: restaurant.id,
    slug: restaurant.slug,
    name: restaurant.name,
    ownerName: restaurant.ownerName,
    address: restaurant.address,
    city: restaurant.city,
    state: restaurant.state,
    pincode: restaurant.pincode,
    phone: restaurant.phone,
    email: restaurant.email,
    contractStartDate: restaurant.contractStartDate?.toISOString() ?? null,
    contractExpiryDate: restaurant.contractExpiryDate?.toISOString() ?? null,
    status: restaurant.status,
    derivedStatus: deriveRestaurantStatus(restaurant),
    remainingDays: contractRemainingDays(restaurant),
    isActive: restaurant.isActive,
    menuUrl: `${base}/m/${restaurant.slug}`,
    createdAt: restaurant.createdAt.toISOString(),
    updatedAt: restaurant.updatedAt.toISOString(),
    deletedAt: restaurant.deletedAt?.toISOString() ?? null,
    _counts: restaurant._count
      ? {
          staff: restaurant._count.staff,
          menuItems: restaurant._count.menuItems,
          orders: restaurant._count.orders,
          tables: restaurant._count.tables,
        }
      : undefined,
  };
}

export type AdminStaffDTO = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
};

export function serializeAdminStaff(staff: {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}): AdminStaffDTO {
  return {
    id: staff.id,
    name: staff.name,
    email: staff.email,
    role: staff.role,
    isActive: staff.isActive,
    tokenVersion: staff.tokenVersion,
    createdAt: staff.createdAt.toISOString(),
    updatedAt: staff.updatedAt.toISOString(),
  };
}