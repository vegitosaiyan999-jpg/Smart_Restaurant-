import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { serializeOwnerSettings } from "@/lib/settings";

export const runtime = "nodejs";

const nullableString = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .transform((value) => (value === "" ? null : value));

const nullableEmail = z
  .union([z.literal(""), z.null(), z.string().email().max(200)])
  .transform((value) => (value === "" ? null : value));

const nullableThreshold = z
  .union([z.literal(""), z.null(), z.coerce.number().min(0).max(1_000_000)])
  .transform((value) => (value === "" ? null : value));

const nullableWhatsApp = z
  .union([
    z.literal(""),
    z.null(),
    z.string().regex(/^\d{10,15}$/, "Use 10–15 digits with country code"),
  ])
  .transform((value) => (value === "" ? null : value));

const schema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    tagline: nullableString(180).optional(),
    description: nullableString(800).optional(),
    address: z.string().trim().min(5).max(300).optional(),
    phone: z.string().trim().min(5).max(40).optional(),
    email: nullableEmail.optional(),
    isActive: z.boolean().optional(),
    taxRatePercent: z.coerce.number().min(0).max(50).optional(),
    deliveryCharge: z.coerce.number().min(0).max(100_000).optional(),
    freeDeliveryThreshold: nullableThreshold.optional(),
    lowStockThreshold: z.coerce.number().int().min(0).max(1_000_000).optional(),
    latitude: z.coerce.number().min(-90).max(90).optional(),
    longitude: z.coerce.number().min(-180).max(180).optional(),
    locationRadiusMeters: z.coerce.number().int().min(25).max(5000).optional(),
    wifiName: nullableString(80).optional(),
    wifiPassword: nullableString(80).optional(),
    printerIp: nullableString(190)
      .refine(
        (value) => value == null || /^[a-zA-Z0-9.\-:]+$/.test(value),
        "Enter a valid IP address or hostname",
      )
      .optional(),
    printerPort: z.coerce.number().int().min(1).max(65_535).optional(),
    whatsappNumber: nullableWhatsApp.optional(),
    acceptOrders: z.boolean().optional(),
    ownerPin: z
      .union([z.literal(""), z.string().regex(/^\d{4}$/, "Owner PIN must be 4 digits")])
      .optional(),
  })
  .strict();

function defined<T extends Record<string, unknown>>(obj: T) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER"]);
    const restaurant = await db.restaurant.findUniqueOrThrow({
      where: { id: staff.restaurantId },
      include: { settings: true },
    });
    return NextResponse.json(serializeOwnerSettings(restaurant));
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER"]);
    const body = await parseJson(request, schema);

    const restaurantData = defined({
      name: body.name,
      tagline: body.tagline,
      description: body.description,
      address: body.address,
      phone: body.phone,
      email: body.email,
      isActive: body.isActive,
    });
    const settingsData = defined({
      taxRatePercent: body.taxRatePercent,
      deliveryCharge: body.deliveryCharge,
      freeDeliveryThreshold: body.freeDeliveryThreshold,
      lowStockThreshold: body.lowStockThreshold,
      latitude: body.latitude,
      longitude: body.longitude,
      locationRadiusMeters: body.locationRadiusMeters,
      wifiName: body.wifiName,
      wifiPassword: body.wifiPassword,
      printerIp: body.printerIp,
      printerPort: body.printerPort,
      whatsappNumber: body.whatsappNumber,
      acceptOrders: body.acceptOrders,
      ...(body.ownerPin
        ? { ownerPinHash: await bcrypt.hash(body.ownerPin, 10) }
        : {}),
    });

    await db.$transaction([
      db.restaurant.update({
        where: { id: staff.restaurantId },
        data: restaurantData,
      }),
      db.restaurantSettings.update({
        where: { restaurantId: staff.restaurantId },
        data: settingsData,
      }),
    ]);

    const restaurant = await db.restaurant.findUniqueOrThrow({
      where: { id: staff.restaurantId },
      include: { settings: true },
    });
    return NextResponse.json(serializeOwnerSettings(restaurant));
  } catch (error) {
    return handleRouteError(error);
  }
}
