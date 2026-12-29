import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  ApiError,
  handleRouteError,
  parseJson,
  requireSuperAdmin,
} from "@/lib/api";
import { db } from "@/lib/db";
import {
  generateUniqueSlug,
  serializeRestaurantAdmin,
} from "@/lib/super-admin";
import {
  normalizeContractExpiry,
  normalizeContractStart,
} from "@/lib/tenancy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    await requireSuperAdmin(request);
    const params = request.nextUrl.searchParams;
    const filter = params.get("filter") ?? "all";
    const search = (params.get("search") ?? "").trim();
    const now = new Date();

    const and: Prisma.RestaurantWhereInput[] = [];
    switch (filter) {
      case "active":
        and.push({
          status: "ACTIVE",
          OR: [
            { contractExpiryDate: null },
            { contractExpiryDate: { gte: now } },
          ],
        });
        break;
      case "expiring-soon":
        and.push({
          status: "ACTIVE",
          contractExpiryDate: { gte: now, lte: new Date(now.getTime() + 30 * 86_400_000) },
        });
        break;
      case "expired":
        and.push({ status: "ACTIVE", contractExpiryDate: { lt: now } });
        break;
      case "suspended":
        and.push({ status: "SUSPENDED" });
        break;
      case "deleted":
        and.push({ status: "DELETED" });
        break;
      case "all":
      default:
        break;
    }
    if (search) {
      and.push({
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { ownerName: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { city: { contains: search, mode: "insensitive" } },
          { slug: { contains: search, mode: "insensitive" } },
        ],
      });
    }

    const restaurants = await db.restaurant.findMany({
      where: and.length ? { AND: and } : {},
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: { staff: true, menuItems: true, orders: true, tables: true },
        },
      },
    });
    return NextResponse.json({
      restaurants: restaurants.map(serializeRestaurantAdmin),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

const createSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    ownerName: z.string().trim().min(2).max(120),
    address: z.string().trim().min(5).max(300),
    city: z.string().trim().min(1).max(80),
    state: z.string().trim().min(1).max(80),
    pincode: z.string().trim().regex(/^\d{4,10}$/, "Enter a valid PIN code"),
    phone: z.string().trim().min(5).max(40),
    email: z
      .union([z.literal(""), z.null(), z.string().email().max(200)])
      .transform((v) => (v === "" ? null : v))
      .optional(),
    contractStartDate: z.coerce.date(),
    contractExpiryDate: z.coerce.date(),
    ownerEmail: z.string().trim().email().max(200),
    ownerPassword: z.string().min(8).max(200),
    managerEmail: z.string().trim().email().max(200),
    managerPassword: z.string().min(8).max(200),
    managerName: z.string().trim().min(2).max(120).optional(),
    kitchenEmail: z.string().trim().email().max(200),
    kitchenPassword: z.string().min(8).max(200),
    kitchenName: z.string().trim().min(2).max(120).optional(),
    latitude: z.coerce.number().min(-90).max(90).optional(),
    longitude: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine((b) => b.contractExpiryDate > b.contractStartDate, {
    message: "Contract expiry must be after the start date",
    path: ["contractExpiryDate"],
  });

/** Register a new restaurant + its Owner/Manager/Kitchen accounts + settings,
 *  atomically, with a unique slug and public QR menu URL. */
export async function POST(request: NextRequest) {
  try {
    const admin = await requireSuperAdmin(request);
    const body = await parseJson(request, createSchema);

    const emails = {
      owner: body.ownerEmail.toLowerCase(),
      manager: body.managerEmail.toLowerCase(),
      kitchen: body.kitchenEmail.toLowerCase(),
    };
    if (new Set(Object.values(emails)).size !== 3) {
      throw new ApiError(
        422,
        "Owner, Manager and Kitchen login emails must be different.",
        "DUPLICATE_EMAILS",
      );
    }
    // Login emails are globally unique — reject collisions up front with a clear message.
    const taken = await db.staff.findMany({
      where: { email: { in: Object.values(emails) } },
      select: { email: true },
    });
    if (taken.length > 0) {
      throw new ApiError(
        409,
        `Login email(s) already in use: ${taken.map((s) => s.email).join(", ")}`,
        "EMAIL_TAKEN",
      );
    }

    const slug = await generateUniqueSlug(body.name);
    const [ownerHash, managerHash, kitchenHash] = await Promise.all([
      bcrypt.hash(body.ownerPassword, 10),
      bcrypt.hash(body.managerPassword, 10),
      bcrypt.hash(body.kitchenPassword, 10),
    ]);
    // One-time owner PIN for >15% discount overrides (returned once, not stored in plaintext).
    const ownerPin = String(
      (await import("node:crypto")).randomInt(0, 10_000),
    ).padStart(4, "0");
    const ownerPinHash = await bcrypt.hash(ownerPin, 10);

    const restaurant = await db.$transaction(async (tx) => {
      const created = await tx.restaurant.create({
        data: {
          slug,
          name: body.name,
          ownerName: body.ownerName,
          address: body.address,
          city: body.city,
          state: body.state,
          pincode: body.pincode,
          phone: body.phone,
          email: body.email ?? null,
          contractStartDate: normalizeContractStart(body.contractStartDate),
          contractExpiryDate: normalizeContractExpiry(body.contractExpiryDate),
          status: "ACTIVE",
          isActive: true,
          settings: {
            create: {
              ownerPinHash,
              latitude: body.latitude ?? 23.0225,
              longitude: body.longitude ?? 72.5714,
            },
          },
          staff: {
            create: [
              {
                name: body.ownerName,
                email: emails.owner,
                passwordHash: ownerHash,
                role: "OWNER",
              },
              {
                name: body.managerName?.trim() || "Manager",
                email: emails.manager,
                passwordHash: managerHash,
                role: "MANAGER",
              },
              {
                name: body.kitchenName?.trim() || "Kitchen",
                email: emails.kitchen,
                passwordHash: kitchenHash,
                role: "KITCHEN",
              },
            ],
          },
        },
        include: {
          _count: {
            select: { staff: true, menuItems: true, orders: true, tables: true },
          },
        },
      });
      await tx.activityLog.create({
        data: {
          adminUserId: admin.id,
          restaurantId: created.id,
          action: "restaurant.registered",
          description: `Registered restaurant "${created.name}" (slug: ${slug}) with Owner, Manager and Kitchen accounts.`,
        },
      });
      return created;
    });

    return NextResponse.json(
      {
        restaurant: serializeRestaurantAdmin(restaurant),
        credentials: {
          owner: { email: emails.owner, role: "OWNER" },
          manager: { email: emails.manager, role: "MANAGER" },
          kitchen: { email: emails.kitchen, role: "KITCHEN" },
        },
        ownerPin,
        message: `Restaurant "${restaurant.name}" registered successfully.`,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
