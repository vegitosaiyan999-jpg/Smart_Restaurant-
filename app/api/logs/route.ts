import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { num } from "@/lib/money";

export const runtime = "nodejs";

/** Owner-only audit feeds for discounts, voids and automation delivery attempts. */
export async function GET(request: NextRequest) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const [discounts, voids, automation] = await Promise.all([
      db.discountLog.findMany({
        where: { restaurantId: owner.restaurantId },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          staff: { select: { name: true } },
          order: { select: { orderNumber: true, table: { select: { name: true } } } },
        },
      }),
      db.voidLog.findMany({
        where: { restaurantId: owner.restaurantId },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          staff: { select: { name: true } },
          order: { select: { orderNumber: true, table: { select: { name: true } } } },
        },
      }),
      db.automationDelivery.findMany({
        where: { restaurantId: owner.restaurantId },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    return NextResponse.json({
      discounts: discounts.map((log) => ({
        id: log.id,
        orderId: log.orderId,
        orderNumber: log.order.orderNumber,
        tableName: log.order.table?.name ?? null,
        staffName: log.staff.name,
        type: log.type,
        value: num(log.value),
        discountAmount: num(log.discountAmount),
        percent: num(log.percent),
        reason: log.reason,
        ownerPinOverride: log.ownerPinOverride,
        approvalId: log.approvalId,
        createdAt: log.createdAt.toISOString(),
      })),
      voids: voids.map((log) => ({
        id: log.id,
        orderId: log.orderId,
        orderNumber: log.order.orderNumber,
        tableName: log.order.table?.name ?? null,
        staffName: log.staff.name,
        amount: num(log.amount),
        reason: log.reason,
        createdAt: log.createdAt.toISOString(),
      })),
      automation: automation.map((delivery) => ({
        id: delivery.id,
        event: delivery.event,
        payload: delivery.payload,
        status: delivery.status,
        attempts: delivery.attempts,
        lastStatusCode: delivery.lastStatusCode,
        lastError: delivery.lastError,
        nextRetryAt: delivery.nextRetryAt?.toISOString() ?? null,
        deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
        createdAt: delivery.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
