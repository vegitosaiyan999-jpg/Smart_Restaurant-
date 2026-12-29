import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireSuperAdmin } from "@/lib/api";
import { db } from "@/lib/db";
import { serializeRestaurantAdmin } from "@/lib/super-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY = 86_400_000;

/** Dashboard counters. Derived states (expired / expiring soon) are computed
 *  server-side from the authoritative clock, never from the browser. */
export async function GET(request: NextRequest) {
  try {
    await requireSuperAdmin(request);
    const now = new Date();
    const in7 = new Date(now.getTime() + 7 * DAY);
    const in30 = new Date(now.getTime() + 30 * DAY);

    const [
      totalRegistered,
      active,
      expired,
      suspended,
      deleted,
      expiringSoon30,
      expiringSoon7,
      recentlyRegistered,
    ] = await Promise.all([
      db.restaurant.count(),
      db.restaurant.count({
        where: {
          status: "ACTIVE",
          OR: [
            { contractExpiryDate: null },
            { contractExpiryDate: { gte: now } },
          ],
        },
      }),
      db.restaurant.count({
        where: { status: "ACTIVE", contractExpiryDate: { lt: now } },
      }),
      db.restaurant.count({ where: { status: "SUSPENDED" } }),
      db.restaurant.count({ where: { status: "DELETED" } }),
      db.restaurant.count({
        where: {
          status: "ACTIVE",
          contractExpiryDate: { gte: now, lte: in30 },
        },
      }),
      db.restaurant.count({
        where: {
          status: "ACTIVE",
          contractExpiryDate: { gte: now, lte: in7 },
        },
      }),
      db.restaurant.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        include: {
          _count: {
            select: { staff: true, menuItems: true, orders: true, tables: true },
          },
        },
      }),
    ]);

    return NextResponse.json({
      totalRegistered,
      active,
      expired,
      suspended,
      deleted,
      expiringSoon30,
      expiringSoon7,
      recentlyRegistered: recentlyRegistered.map(serializeRestaurantAdmin),
      generatedAt: now.toISOString(),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
