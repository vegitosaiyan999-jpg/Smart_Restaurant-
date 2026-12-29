import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { serializeTable } from "@/lib/serializers";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  capacity: z.coerce.number().int().min(1).max(50).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const table = await db.diningTable.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!table) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    if (body.name && body.name !== table.name) {
      const clash = await db.diningTable.findFirst({
        where: { restaurantId: staff.restaurantId, name: body.name, id: { not: id } },
      });
      if (clash) {
        return NextResponse.json({ error: "A table with that name already exists" }, { status: 409 });
      }
    }
    const updated = await db.diningTable.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.capacity !== undefined ? { capacity: body.capacity } : {}),
      },
    });
    return NextResponse.json({ table: serializeTable(updated) });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER"]);
    const { id } = await context.params;
    const table = await db.diningTable.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!table) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    const openCount = await db.order.count({
      where: {
        tableId: id,
        status: { not: "CANCELLED" },
        OR: [
          { status: { in: ["PLACED", "PREPARING", "READY"] } },
          { paymentStatus: { not: "PAID" } },
        ],
      },
    });
    if (openCount > 0) {
      return NextResponse.json(
        { error: "Close the open orders on this table before deleting it." },
        { status: 409 },
      );
    }
    await db.diningTable.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
