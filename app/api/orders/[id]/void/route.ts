import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { ORDER_INCLUDE } from "@/lib/order-include";
import { triggerOrderAutomation } from "@/lib/order-automation";
import { emitRealtime, REALTIME } from "@/lib/realtime";
import { serializeOrder, serializeOrderForGuest } from "@/lib/serializers";
import { syncTableStatus } from "@/lib/tables";

export const runtime = "nodejs";

const schema = z.object({
  reason: z.string().trim().min(3).max(300),
});

/**
 * Voids an unpaid order, restores its stock, and writes a VoidLog row. Paid
 * orders are refused because this app does not implement refunds.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const previous = await db.order.findFirst({
      where: { id, restaurantId: staff.restaurantId },
      include: { items: true },
    });
    if (!previous) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
    if (previous.status === "CANCELLED") {
      throw new ApiError(409, "This order is already voided", "ORDER_CANCELLED");
    }
    if (previous.paymentStatus === "PAID") {
      throw new ApiError(
        409,
        "Paid orders cannot be voided here. Process a refund in Razorpay first.",
        "PAID_ORDER_VOID",
      );
    }

    await db.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: {
          id: previous.id,
          status: { not: "CANCELLED" },
          paymentStatus: { not: "PAID" },
        },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
      if (changed.count !== 1) {
        throw new ApiError(409, "This order just changed. Refresh and try again.", "STALE_ORDER");
      }
      for (const item of previous.items) {
        if (!item.menuItemId) continue;
        await tx.menuItem.updateMany({
          where: { id: item.menuItemId, restaurantId: staff.restaurantId },
          data: { stockCount: { increment: item.quantity } },
        });
      }
      await tx.orderStatusHistory.create({
        data: {
          orderId: previous.id,
          fromStatus: previous.status,
          toStatus: "CANCELLED",
          actorType: "STAFF",
          actorId: staff.id,
          note: `Voided: ${body.reason}`,
        },
      });
      await tx.voidLog.create({
        data: {
          restaurantId: staff.restaurantId,
          orderId: previous.id,
          staffId: staff.id,
          amount: previous.total,
          reason: body.reason,
        },
      });
      await syncTableStatus(tx, previous.tableId);
    });

    const full = await db.order.findUniqueOrThrow({
      where: { id: previous.id },
      include: ORDER_INCLUDE,
    });
    const serialized = serializeOrder(full);
    void emitRealtime(
      [
        REALTIME.staff(full.restaurantId),
        REALTIME.kds(full.restaurantId),
        REALTIME.order(full.restaurantId, previous.id),
        REALTIME.track(full.restaurantId, previous.id),
      ],
      "order:updated",
      { orderId: previous.id, order: serializeOrderForGuest(full) },
    );
    void emitRealtime(REALTIME.staff(full.restaurantId), "tables:changed", {});
    await triggerOrderAutomation(previous.id, previous.status);
    return NextResponse.json({ order: serialized });
  } catch (error) {
    return handleRouteError(error);
  }
}
