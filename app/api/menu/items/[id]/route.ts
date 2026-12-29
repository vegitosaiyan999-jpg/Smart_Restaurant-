import type { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { getMenuItemDTO } from "@/lib/menu-queries";
import { optimizeAndStoreImage, parseMenuInput, toDbBytes } from "@/lib/menu-input";
import { D } from "@/lib/money";

export const runtime = "nodejs";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER"]);
    const { id } = await context.params;
    const existing = await db.menuItem.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!existing) return NextResponse.json({ error: "Menu item not found" }, { status: 404 });

    const { fields, imageFile, removeImage } = await parseMenuInput(request, true);
    if (fields.categoryId) {
      const category = await db.category.findFirst({
        where: { id: fields.categoryId, restaurantId: staff.restaurantId },
      });
      if (!category) {
        return NextResponse.json(
          { error: "Choose a category that belongs to this restaurant", code: "BAD_CATEGORY" },
          { status: 422 },
        );
      }
    }

    const data: Prisma.MenuItemUncheckedUpdateInput = {
      ...fields,
      ...(fields.price !== undefined ? { price: new D(fields.price) } : {}),
    };

    if (imageFile) {
      const optimized = await optimizeAndStoreImage(imageFile);
      data.imageUrl =
        optimized.storage === "database"
          ? `/api/menu/images/${id}?v=${Date.now()}`
          : optimized.imageUrl;
      data.imageData = optimized.imageData ? toDbBytes(optimized.imageData) : null;
      data.imageMime = optimized.imageMime;
      data.imageWidth = optimized.imageWidth;
      data.imageHeight = optimized.imageHeight;
      data.imageSize = optimized.imageSize;
    } else if (removeImage) {
      data.imageUrl = null;
      data.imageData = null;
      data.imageMime = null;
      data.imageWidth = null;
      data.imageHeight = null;
      data.imageSize = null;
    }

    await db.menuItem.update({ where: { id }, data });
    return NextResponse.json({ item: await getMenuItemDTO(id, staff.restaurantId) });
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
    const item = await db.menuItem.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!item) return NextResponse.json({ error: "Menu item not found" }, { status: 404 });
    await db.menuItem.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
