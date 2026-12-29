import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson } from "@/lib/api";
import { db } from "@/lib/db";
import { hashIp } from "@/lib/crypto";
import { distanceMeters } from "@/lib/geo";
import { signVerifyToken } from "@/lib/jwt";
import {
  deriveRestaurantStatus,
  inaccessibilityMessage,
  isRestaurantAccessible,
} from "@/lib/tenancy";

export const runtime = "nodejs";

const schema = z.object({
  slug: z.string().trim().min(1).max(120),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
});

export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, schema);
    const restaurant = await db.restaurant.findFirst({
      where: { slug: body.slug },
      include: { settings: true },
    });
    if (!restaurant?.settings) {
      throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    }
    const derived = deriveRestaurantStatus(restaurant);
    if (!isRestaurantAccessible(derived)) {
      throw new ApiError(
        403,
        inaccessibilityMessage(derived),
        `RESTAURANT_${derived}`,
      );
    }
    const settings = restaurant.settings;
    const distance = distanceMeters(
      { latitude: body.latitude, longitude: body.longitude },
      { latitude: settings.latitude, longitude: settings.longitude },
    );
    const rounded = Math.round(distance);
    const ipHash = hashIp(request.headers.get("x-forwarded-for") ?? "local");
    void ipHash;

    if (distance > settings.locationRadiusMeters) {
      throw new ApiError(
        403,
        `You're about ${rounded}m from ${restaurant.name}. Dine-in verification needs you within ${settings.locationRadiusMeters}m, or use your table PIN.`,
        "OUT_OF_RANGE",
        { distanceMeters: rounded, allowedRadiusMeters: settings.locationRadiusMeters },
      );
    }
    const verificationToken = await signVerifyToken({
      restaurantId: restaurant.id,
      scope: "location",
    });
    return NextResponse.json({
      verified: true,
      method: "LOCATION",
      distanceMeters: rounded,
      allowedRadiusMeters: settings.locationRadiusMeters,
      verificationToken,
      expiresInSeconds: 1800,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
