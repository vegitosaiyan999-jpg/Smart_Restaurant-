import { NextRequest, NextResponse } from "next/server";
import {
  assertRestaurantAccessible,
  handleRouteError,
  optionalStaff,
} from "@/lib/api";
import { db } from "@/lib/db";
import { ORDER_INCLUDE } from "@/lib/order-include";
import { authorizeOrderAccess } from "@/lib/orders";
import { serializeOrder } from "@/lib/serializers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public order tracking. Requires either a staff session or the order's tracking token. */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const order = await db.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    // Expired / suspended / deleted restaurants stop serving order data too.
    await assertRestaurantAccessible(order.restaurantId);
    const staff = await optionalStaff(request);
    const token = request.nextUrl.searchParams.get("token");
    const allowed = await authorizeOrderAccess({ order, trackingToken: token, staff });
    if (!allowed) {
      return NextResponse.json(
        { error: "This tracking link is invalid or has expired", code: "TRACKING_DENIED" },
        { status: 403 },
      );
    }
    return NextResponse.json({ order: serializeOrder(order) });
  } catch (error) {
    return handleRouteError(error);
  }
}
