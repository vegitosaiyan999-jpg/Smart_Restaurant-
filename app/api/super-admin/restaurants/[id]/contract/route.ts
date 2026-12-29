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
import {
  contractRemainingDays,
  deriveRestaurantStatus,
  normalizeContractExpiry,
  normalizeContractStart,
} from "@/lib/tenancy";

export const runtime = "nodejs";

const schema = z
  .object({
    contractStartDate: z.coerce.date().optional(),
    contractExpiryDate: z.coerce.date().optional(),
  })
  .refine((b) => b.contractStartDate || b.contractExpiryDate, {
    message: "Provide a start date, an expiry date, or both",
  });

/** Extend or change a restaurant's contract. Restores access when the new
 *  contract is valid (and the restaurant isn't suspended/deleted). */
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

    const start = body.contractStartDate
      ? normalizeContractStart(body.contractStartDate)
      : restaurant.contractStartDate;
    const expiry = body.contractExpiryDate
      ? normalizeContractExpiry(body.contractExpiryDate)
      : restaurant.contractExpiryDate;
    if (start && expiry && expiry <= start) {
      throw new ApiError(
        422,
        "Contract expiry must be after the start date",
        "INVALID_CONTRACT_DATES",
      );
    }

    const updated = await db.restaurant.update({
      where: { id },
      data: {
        contractStartDate: start,
        contractExpiryDate: expiry,
      },
    });
    const derived = deriveRestaurantStatus(updated);
    await logActivity({
      adminUserId: admin.id,
      restaurantId: id,
      action: "restaurant.contract_updated",
      description: `Contract for "${updated.name}" set to ${start?.toISOString().slice(0, 10)} → ${expiry?.toISOString().slice(0, 10)}. Effective status: ${derived}.`,
    });

    const accessRestored =
      restaurant.status === "SUSPENDED" || restaurant.status === "DELETED"
        ? false
        : derived === "ACTIVE" || derived === "EXPIRING_SOON";
    return NextResponse.json({
      restaurant: {
        id: updated.id,
        contractStartDate: updated.contractStartDate?.toISOString() ?? null,
        contractExpiryDate: updated.contractExpiryDate?.toISOString() ?? null,
        derivedStatus: derived,
        remainingDays: contractRemainingDays(updated),
      },
      accessRestored,
      message: accessRestored
        ? `Contract updated. "${updated.name}" is active with ${contractRemainingDays(updated) ?? "unlimited"} days remaining.`
        : `Contract updated. Note: "${updated.name}" is ${restaurant.status.toLowerCase()}, so access stays blocked until it is activated.`,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
