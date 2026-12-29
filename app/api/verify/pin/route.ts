import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, getClientIp, handleRouteError, parseJson } from "@/lib/api";
import { hashIp, verifyPin } from "@/lib/crypto";
import { db } from "@/lib/db";
import { signVerifyToken } from "@/lib/jwt";
import {
  deriveRestaurantStatus,
  inaccessibilityMessage,
  isRestaurantAccessible,
} from "@/lib/tenancy";

export const runtime = "nodejs";

const schema = z.object({
  slug: z.string().trim().min(1).max(120),
  tableId: z.string().min(1),
  pin: z.string().regex(/^\d{4}$/, "Enter the 4-digit PIN printed on your table"),
});

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;

export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, schema);
    const restaurant = await db.restaurant.findFirst({
      where: { slug: body.slug },
      include: { settings: true },
    });
    if (!restaurant) throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    const derived = deriveRestaurantStatus(restaurant);
    if (!isRestaurantAccessible(derived)) {
      throw new ApiError(
        403,
        inaccessibilityMessage(derived),
        `RESTAURANT_${derived}`,
      );
    }

    const table = await db.diningTable.findFirst({
      where: { id: body.tableId, restaurantId: restaurant.id },
    });
    const ipHash = hashIp(getClientIp(request));
    const since = new Date(Date.now() - WINDOW_MS);
    const recentFailures = await db.verificationAttempt.count({
      where: { restaurantId: restaurant.id, ipHash, success: false, createdAt: { gte: since } },
    });
    if (recentFailures >= MAX_FAILURES) {
      throw new ApiError(
        429,
        "Too many incorrect PIN attempts. Wait 15 minutes or ask a team member for help.",
        "PIN_RATE_LIMITED",
        { retryAfterSeconds: 900 },
      );
    }

    const valid = Boolean(
      table &&
        verifyPin({
          pin: body.pin,
          restaurantId: restaurant.id,
          pinVersion: table.pinVersion,
          expectedHash: table.pinHash,
        }),
    );
    await db.verificationAttempt.create({
      data: {
        restaurantId: restaurant.id,
        tableId: table?.id ?? null,
        ipHash,
        success: valid,
      },
    });
    if (!valid || !table) {
      throw new ApiError(
        401,
        "That table and PIN don't match. Check the card on your table and try again.",
        "INVALID_PIN",
      );
    }
    const verificationToken = await signVerifyToken({
      restaurantId: restaurant.id,
      scope: "pin",
      tableId: table.id,
      pinVersion: table.pinVersion,
    });
    return NextResponse.json({
      verified: true,
      method: "PIN",
      table: { id: table.id, name: table.name },
      verificationToken,
      expiresInSeconds: 4 * 60 * 60,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
