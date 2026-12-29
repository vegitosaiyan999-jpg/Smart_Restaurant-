import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { ORDER_INCLUDE } from "@/lib/order-include";
import { createOrder } from "@/lib/orders";
import { serializeOrder } from "@/lib/serializers";
import { OPEN_TABLE_ORDER } from "@/lib/tables";

export const runtime = "nodejs";

const schema = z.object({
  slug: z.string().trim().min(1).max(120),
  orderType: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]),
  tableId: z.string().nullish(),
  verificationToken: z.string().nullish(),
  phone: z.string().trim().max(40).nullish(),
  customerName: z.string().trim().max(80).nullish(),
  address: z.string().trim().max(500).nullish(),
  notes: z.string().trim().max(500).nullish(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.coerce.number().int().min(1).max(99),
      }),
    )
    .min(1)
    .max(50),
  idempotencyKey: z.string().trim().min(8).max(120).nullish(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, schema);
    const result = await createOrder(body);
    return NextResponse.json(result, { status: result.idempotent ? 200 : 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER", "CASHIER"]);
    const scope = request.nextUrl.searchParams.get("scope") ?? "active";
    const where =
      scope === "all"
        ? { restaurantId: staff.restaurantId }
        : scope === "today"
          ? { restaurantId: staff.restaurantId, createdAt: { gte: startOfToday() } }
          : { restaurantId: staff.restaurantId, ...OPEN_TABLE_ORDER };
    const orders = await db.order.findMany({
      where,
      include: ORDER_INCLUDE,
      orderBy: { placedAt: "desc" },
      take: scope === "all" ? 200 : 100,
    });
    return NextResponse.json({ orders: orders.map(serializeOrder) });
  } catch (error) {
    return handleRouteError(error);
  }
}

function startOfToday(): Date {
  const now = new Date();
  const istOffset = 330 * 60 * 1000;
  const local = new Date(now.getTime() + istOffset);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - istOffset);
}
