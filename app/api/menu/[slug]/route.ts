import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/api";
import { db } from "@/lib/db";
import { PUBLIC_RESTAURANT_INCLUDE } from "@/lib/menu-select";
import { serializePublicRestaurant } from "@/lib/serializers";
import {
  deriveRestaurantStatus,
  inaccessibilityMessage,
  isRestaurantAccessible,
} from "@/lib/tenancy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const restaurant = await db.restaurant.findFirst({
      where: { slug },
      include: PUBLIC_RESTAURANT_INCLUDE,
    });
    if (!restaurant) {
      return NextResponse.json({ error: "Restaurant not found" }, { status: 404 });
    }
    // Server-side contract/status gate: suspended, expired and deleted
    // restaurants stop serving their public QR menu.
    const derived = deriveRestaurantStatus(restaurant);
    if (!isRestaurantAccessible(derived)) {
      return NextResponse.json(
        {
          error: inaccessibilityMessage(derived),
          code: `RESTAURANT_${derived}`,
          status: derived,
        },
        { status: derived === "DELETED" ? 404 : 403 },
      );
    }
    return NextResponse.json({ restaurant: serializePublicRestaurant(restaurant) });
  } catch (error) {
    return handleRouteError(error);
  }
}
