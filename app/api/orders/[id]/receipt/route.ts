import { NextRequest, NextResponse } from "next/server";
import {
  assertRestaurantAccessible,
  handleRouteError,
  optionalStaff,
} from "@/lib/api";
import { db } from "@/lib/db";
import { ORDER_INCLUDE } from "@/lib/order-include";
import { authorizeOrderAccess } from "@/lib/orders";
import { buildReceiptPdf } from "@/lib/receipt-pdf";
import { serializeOrder } from "@/lib/serializers";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const order = await db.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    await assertRestaurantAccessible(order.restaurantId);
    const staff = await optionalStaff(request);
    const allowed = await authorizeOrderAccess({
      order,
      trackingToken: request.nextUrl.searchParams.get("token"),
      staff,
    });
    if (!allowed) {
      return NextResponse.json({ error: "This receipt link is not valid" }, { status: 403 });
    }
    const restaurant = await db.restaurant.findUniqueOrThrow({
      where: { id: order.restaurantId },
    });
    const pdf = await buildReceiptPdf(serializeOrder(order), {
      name: restaurant.name,
      address: restaurant.address,
      phone: restaurant.phone,
      email: restaurant.email,
    });
    return new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="receipt-${order.orderNumber}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
