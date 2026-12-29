import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  handleRouteError,
  parseJson,
  requireSuperAdmin,
} from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity, serializeRestaurantAdmin } from "@/lib/super-admin";
import { serializeAdminStaff } from "@/lib/super-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function loadRestaurant(id: string) {
  return db.restaurant.findUnique({
    where: { id },
    include: {
      settings: true,
      staff: { orderBy: { role: "asc" } },
      _count: {
        select: { staff: true, menuItems: true, orders: true, tables: true },
      },
    },
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireSuperAdmin(request);
    const { id } = await context.params;
    const restaurant = await loadRestaurant(id);
    if (!restaurant) {
      throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    }
    return NextResponse.json({
      restaurant: serializeRestaurantAdmin(restaurant),
      staff: restaurant.staff.map(serializeAdminStaff),
      settings: restaurant.settings
        ? {
            taxRatePercent: Number(restaurant.settings.taxRatePercent),
            deliveryCharge: Number(restaurant.settings.deliveryCharge),
            lowStockThreshold: restaurant.settings.lowStockThreshold,
            locationRadiusMeters: restaurant.settings.locationRadiusMeters,
            wifiName: restaurant.settings.wifiName,
            printerIp: restaurant.settings.printerIp,
            whatsappNumber: restaurant.settings.whatsappNumber,
            acceptOrders: restaurant.settings.acceptOrders,
          }
        : null,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
  address: z.string().trim().min(5).max(300).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  state: z.string().trim().min(1).max(80).optional(),
  pincode: z.string().trim().regex(/^\d{4,10}$/).optional(),
  phone: z.string().trim().min(5).max(40).optional(),
  email: z
    .union([z.literal(""), z.null(), z.string().email().max(200)])
    .transform((v) => (v === "" ? null : v))
    .optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireSuperAdmin(request);
    const { id } = await context.params;
    const restaurant = await loadRestaurant(id);
    if (!restaurant) {
      throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    }
    const body = await parseJson(request, updateSchema);
    const updated = await db.restaurant.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.ownerName !== undefined ? { ownerName: body.ownerName } : {}),
        ...(body.address !== undefined ? { address: body.address } : {}),
        ...(body.city !== undefined ? { city: body.city } : {}),
        ...(body.state !== undefined ? { state: body.state } : {}),
        ...(body.pincode !== undefined ? { pincode: body.pincode } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.email !== undefined ? { email: body.email } : {}),
      },
      include: {
        _count: {
          select: { staff: true, menuItems: true, orders: true, tables: true },
        },
      },
    });
    await logActivity({
      adminUserId: admin.id,
      restaurantId: id,
      action: "restaurant.updated",
      description: `Updated restaurant details for "${updated.name}".`,
    });
    return NextResponse.json({ restaurant: serializeRestaurantAdmin(updated) });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Soft-delete (archive): disables access + QR menu, keeps financial/order/audit
 *  records intact. The slug stays reserved so its QR URL is never reused. */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireSuperAdmin(request);
    const { id } = await context.params;
    const restaurant = await db.restaurant.findUnique({ where: { id } });
    if (!restaurant) {
      throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    }
    if (restaurant.status === "DELETED") {
      return NextResponse.json({
        restaurant: serializeRestaurantAdmin({
          ...restaurant,
          _count: { staff: 0, menuItems: 0, orders: 0, tables: 0 },
        }),
        message: "Restaurant is already archived.",
      });
    }
    await db.restaurant.update({
      where: { id },
      data: { status: "DELETED", isActive: false, deletedAt: new Date() },
    });
    await logActivity({
      adminUserId: admin.id,
      restaurantId: id,
      action: "restaurant.archived",
      description: `Archived restaurant "${restaurant.name}". Sessions and QR menu disabled; records preserved.`,
    });
    return NextResponse.json({
      ok: true,
      message: `Restaurant "${restaurant.name}" archived. Its QR menu and dashboards are now disabled.`,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
