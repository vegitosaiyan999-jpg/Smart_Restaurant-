import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { markOrderPaid } from "@/lib/orders";

export const runtime = "nodejs";

const schema = z.object({ orderId: z.string().min(1) });

/** Counter payment: allowed for front-of-house staff; still idempotent and audited. */
export async function POST(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["CASHIER", "MANAGER", "OWNER"]);
    const body = await parseJson(request, schema);
    const { db } = await import("@/lib/db");
    const order = await db.order.findFirst({
      where: { id: body.orderId, restaurantId: staff.restaurantId },
    });
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    const result = await markOrderPaid({
      orderId: order.id,
      provider: "CASH",
      method: "cash",
      actorType: "STAFF",
      actorId: staff.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
