import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireSuperAdmin } from "@/lib/api";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Super Admin activity trail (newest first), optionally scoped to one restaurant. */
export async function GET(request: NextRequest) {
  try {
    await requireSuperAdmin(request);
    const params = request.nextUrl.searchParams;
    const restaurantId = params.get("restaurantId") ?? undefined;
    const take = Math.min(Number(params.get("take") ?? 100) || 100, 500);

    const logs = await db.activityLog.findMany({
      where: restaurantId ? { restaurantId } : {},
      orderBy: { createdAt: "desc" },
      take,
      include: {
        adminUser: { select: { name: true, email: true } },
        restaurant: { select: { name: true, slug: true } },
      },
    });
    return NextResponse.json({
      logs: logs.map((log) => ({
        id: log.id,
        action: log.action,
        description: log.description,
        createdAt: log.createdAt.toISOString(),
        admin: log.adminUser
          ? { name: log.adminUser.name, email: log.adminUser.email }
          : null,
        restaurant: log.restaurant
          ? { name: log.restaurant.name, slug: log.restaurant.slug }
          : null,
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
