import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z
    .union([z.string().trim().max(300), z.null()])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  sortOrder: z.coerce.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER"]);
    const { id } = await context.params;
    const category = await db.category.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!category) return NextResponse.json({ error: "Category not found" }, { status: 404 });
    const body = await parseJson(request, schema);
    if (body.name && body.name !== category.name) {
      const clash = await db.category.findFirst({
        where: { restaurantId: staff.restaurantId, name: body.name, id: { not: id } },
      });
      if (clash) {
        return NextResponse.json({ error: "A category with that name already exists" }, { status: 409 });
      }
    }
    const updated = await db.category.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });
    return NextResponse.json({
      category: {
        id: updated.id,
        name: updated.name,
        description: updated.description,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
      },
    });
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
    const category = await db.category.findFirst({
      where: { id, restaurantId: staff.restaurantId },
      include: { _count: { select: { menuItems: true } } },
    });
    if (!category) return NextResponse.json({ error: "Category not found" }, { status: 404 });
    if (category._count.menuItems > 0) {
      return NextResponse.json(
        {
          error: "Move or delete the dishes in this category first.",
          code: "CATEGORY_NOT_EMPTY",
        },
        { status: 409 },
      );
    }
    await db.category.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
