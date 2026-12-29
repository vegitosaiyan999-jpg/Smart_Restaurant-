import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { getOwnerMenu } from "@/lib/menu-queries";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    return NextResponse.json({ categories: await getOwnerMenu(staff.restaurantId) });
  } catch (error) {
    return handleRouteError(error);
  }
}

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z
    .union([z.string().trim().max(300), z.null()])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  sortOrder: z.coerce.number().int().min(0).max(100_000).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export async function POST(request: NextRequest) {
  try {
    const staff = await requireStaff(request, ["OWNER"]);
    const body = await parseJson(request, schema);
    const exists = await db.category.findFirst({
      where: { restaurantId: staff.restaurantId, name: body.name },
    });
    if (exists) {
      return NextResponse.json(
        { error: "A category with that name already exists", code: "CATEGORY_EXISTS" },
        { status: 409 },
      );
    }
    const category = await db.category.create({
      data: {
        restaurantId: staff.restaurantId,
        name: body.name,
        description: body.description ?? null,
        sortOrder: body.sortOrder,
        isActive: body.isActive,
      },
    });
    return NextResponse.json(
      {
        category: {
          id: category.id,
          name: category.name,
          description: category.description,
          sortOrder: category.sortOrder,
          isActive: category.isActive,
          itemCount: 0,
          menuItems: [],
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
