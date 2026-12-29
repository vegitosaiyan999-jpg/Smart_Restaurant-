import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { getMenuItemDTO, getOwnerMenu } from "@/lib/menu-queries";
import { optimizeAndStoreImage, parseMenuInput, toDbBytes } from "@/lib/menu-input";
import { D } from "@/lib/money";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    return NextResponse.json({ categories: await getOwnerMenu(staff.restaurantId) });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER"]);
    const { fields, imageFile } = await parseMenuInput(request, false);
    const category = await db.category.findFirst({
      where: { id: fields.categoryId!, restaurantId: staff.restaurantId },
    });
    if (!category) {
      return NextResponse.json(
        { error: "Choose a category that belongs to this restaurant", code: "BAD_CATEGORY" },
        { status: 422 },
      );
    }

    const id = randomUUID();
    let imageColumns: {
      imageUrl: string | null;
      imageData: Uint8Array<ArrayBuffer> | null;
      imageMime: string | null;
      imageWidth: number | null;
      imageHeight: number | null;
      imageSize: number | null;
    } = {
      imageUrl: null,
      imageData: null,
      imageMime: null,
      imageWidth: null,
      imageHeight: null,
      imageSize: null,
    };
    if (imageFile) {
      const optimized = await optimizeAndStoreImage(imageFile);
      imageColumns = {
        imageUrl:
          optimized.storage === "database"
            ? `/api/menu/images/${id}?v=${Date.now()}`
            : optimized.imageUrl,
        imageData: optimized.imageData ? toDbBytes(optimized.imageData) : null,
        imageMime: optimized.imageMime,
        imageWidth: optimized.imageWidth,
        imageHeight: optimized.imageHeight,
        imageSize: optimized.imageSize,
      };
    }

    const created = await db.menuItem.create({
      data: {
        id,
        restaurantId: staff.restaurantId,
        categoryId: fields.categoryId!,
        name: fields.name!,
        description: fields.description ?? "",
        price: new D(fields.price!),
        isVegetarian: fields.isVegetarian ?? true,
        tags: fields.tags ?? [],
        isAvailable: fields.isAvailable ?? true,
        stockCount: fields.stockCount ?? 0,
        lowStockThreshold: fields.lowStockThreshold ?? null,
        sortOrder: fields.sortOrder ?? 0,
        ...imageColumns,
      },
    });
    return NextResponse.json(
      { item: await getMenuItemDTO(created.id, staff.restaurantId) },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
