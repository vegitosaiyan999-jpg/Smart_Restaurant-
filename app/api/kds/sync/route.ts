import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { ORDER_INCLUDE } from "@/lib/order-include";
import { transitionOrderStatus } from "@/lib/orders";
import { serializeOrder } from "@/lib/serializers";

export const runtime = "nodejs";

const schema = z.object({
  actions: z
    .array(
      z.object({
        orderId: z.string().min(1),
        status: z.enum(["PREPARING", "READY", "SERVED"]),
        clientActionId: z.string().trim().min(6).max(100),
        queuedAt: z.string().optional(),
      }),
    )
    .max(100),
});

/**
 * Replays the KDS offline queue. Each queued action carries a stable
 * clientActionId, so replaying after a flaky connection can never duplicate a
 * transition. Per-action conflicts are returned alongside fresh active orders;
 * the client can safely drop acknowledged actions.
 */
export async function POST(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["KITCHEN", "MANAGER", "OWNER"]);
    const body = await parseJson(request, schema);

    const results: Array<{
      clientActionId: string;
      orderId: string;
      ok: boolean;
      status?: string;
      alreadyApplied?: boolean;
      error?: { code?: string; message: string };
    }> = [];

    for (const action of body.actions) {
      try {
        const result = await transitionOrderStatus({
          orderId: action.orderId,
          staff,
          to: action.status,
          clientActionId: action.clientActionId,
        });
        results.push({
          clientActionId: action.clientActionId,
          orderId: action.orderId,
          ok: true,
          status: result.order.status,
          alreadyApplied: result.alreadyApplied,
        });
      } catch (error) {
        if (error instanceof ApiError) {
          results.push({
            clientActionId: action.clientActionId,
            orderId: action.orderId,
            ok: false,
            error: { code: error.code, message: error.message },
          });
        } else {
          console.error("[kds/sync] action failed", error);
          results.push({
            clientActionId: action.clientActionId,
            orderId: action.orderId,
            ok: false,
            error: { code: "INTERNAL_ERROR", message: "Could not apply this action" },
          });
        }
      }
    }

    const orders = await db.order.findMany({
      where: { restaurantId: staff.restaurantId, status: { in: ["PLACED", "PREPARING", "READY"] } },
      include: ORDER_INCLUDE,
      orderBy: { placedAt: "asc" },
      take: 100,
    });
    return NextResponse.json({
      results,
      orders: orders.map(serializeOrder),
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
