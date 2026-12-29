import { NextRequest, NextResponse } from "next/server";
import { ApiError, handleRouteError, requireSuperAdmin } from "@/lib/api";
import { db } from "@/lib/db";
import { serializeAdminStaff } from "@/lib/super-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** List a restaurant's dashboard accounts. Plaintext passwords are never stored
 *  or returned — only account status and metadata. */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireSuperAdmin(request);
    const { id } = await context.params;
    const restaurant = await db.restaurant.findUnique({ where: { id } });
    if (!restaurant) {
      throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    }
    const staff = await db.staff.findMany({
      where: { restaurantId: id },
      orderBy: { role: "asc" },
    });
    return NextResponse.json({
      restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
      staff: staff.map(serializeAdminStaff),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
