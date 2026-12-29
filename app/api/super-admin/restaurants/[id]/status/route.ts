import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  handleRouteError,
  parseJson,
  requireSuperAdmin,
} from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/super-admin";

export const runtime = "nodejs";

const schema = z.object({
  action: z.enum(["suspend", "activate"]),
});

/** Suspend / reactivate a restaurant. Takes effect on the very next request
 *  (status is checked server-side everywhere) — no logout required. */
export async function PATCH(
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
    const body = await parseJson(request, schema);

    if (body.action === "suspend") {
      await db.restaurant.update({
        where: { id },
        data: { status: "SUSPENDED", isActive: false },
      });
      await logActivity({
        adminUserId: admin.id,
        restaurantId: id,
        action: "restaurant.suspended",
        description: `Suspended "${restaurant.name}". All dashboards, QR menu and APIs are blocked.`,
      });
      return NextResponse.json({
        ok: true,
        status: "SUSPENDED",
        message: "Restaurant temporarily suspended by platform administrator.",
      });
    }

    // Activate: allowed when the contract is still valid (or undated).
    const now = new Date();
    const contractValid =
      !restaurant.contractExpiryDate ||
      restaurant.contractExpiryDate.getTime() >= now.getTime();
    if (!contractValid) {
      throw new ApiError(
        409,
        "This restaurant's contract has expired. Extend the contract before reactivating.",
        "CONTRACT_EXPIRED",
      );
    }
    await db.restaurant.update({
      where: { id },
      data: { status: "ACTIVE", isActive: true, deletedAt: null },
    });
    await logActivity({
      adminUserId: admin.id,
      restaurantId: id,
      action: "restaurant.activated",
      description: `Reactivated "${restaurant.name}".`,
    });
    return NextResponse.json({
      ok: true,
      status: "ACTIVE",
      message: `Restaurant "${restaurant.name}" is active again.`,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
