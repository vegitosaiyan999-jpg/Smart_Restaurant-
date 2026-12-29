import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { getMenuItemDTO } from "@/lib/menu-queries";
import { triggerLowStockAlert } from "@/lib/notifications";

export const runtime = "nodejs";

const schema = z
  .object({
    stockCount: z.coerce.number().int().min(0).max(1_000_000).optional(),
    delta: z.coerce.number().int().min(-1_000_000).max(1_000_000).optional(),
    isAvailable: z.boolean().optional(),
    lowStockThreshold: z.coerce.number().int().min(0).max(1_000_000).nullable().optional(),
  })
  .refine((value) => value.stockCount !== undefined || value.delta !== undefined || value.isAvailable !== undefined || value.lowStockThreshold !== undefined, {
    message: "Provide a stock count, delta, availability or threshold",
  });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const item = await db.menuItem.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!item) return NextResponse.json({ error: "Menu item not found" }, { status: 404 });

    let stockCount = item.stockCount;
    if (body.stockCount !== undefined) stockCount = body.stockCount;
    if (body.delta !== undefined) stockCount += body.delta;
    if (stockCount < 0) {
      throw new ApiError(422, "Stock cannot go below zero", "INVALID_STOCK");
    }

    await db.menuItem.update({
      where: { id },
      data: {
        stockCount,
        ...(body.isAvailable !== undefined ? { isAvailable: body.isAvailable } : {}),
        ...(body.lowStockThreshold !== undefined
          ? { lowStockThreshold: body.lowStockThreshold }
          : {}),
      },
    });
    const lowStockAlerted = await triggerLowStockAlert(id);
    return NextResponse.json({
      item: await getMenuItemDTO(id, staff.restaurantId),
      lowStockAlerted,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
