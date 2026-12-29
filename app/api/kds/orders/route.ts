import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { ORDER_INCLUDE } from "@/lib/order-include";
import { serializeOrder } from "@/lib/serializers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["KITCHEN", "MANAGER", "OWNER"]);
    const orders = await db.order.findMany({
      where: { restaurantId: staff.restaurantId, status: { in: ["PLACED", "PREPARING", "READY"] } },
      include: ORDER_INCLUDE,
      orderBy: { placedAt: "asc" },
      take: 100,
    });
    return NextResponse.json({
      orders: orders.map(serializeOrder),
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
