import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { ApiError, handleRouteError, requireSuperAdmin } from "@/lib/api";
import { db } from "@/lib/db";

export const runtime = "nodejs";

/** Returns the restaurant's public QR menu URL + a rendered QR (data URL).
 *  The URL is slug-based and stable across contract renewals, so QR codes never
 *  need reprinting when a contract is extended. */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireSuperAdmin(request);
    const { id } = await context.params;
    const restaurant = await db.restaurant.findUnique({
      where: { id },
      select: { id: true, slug: true, name: true, status: true },
    });
    if (!restaurant) {
      throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
    }
    const base =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ??
      "http://localhost:3000";
    const menuUrl = `${base}/m/${restaurant.slug}`;
    const qrDataUrl = await QRCode.toDataURL(menuUrl, {
      width: 360,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#173F35", light: "#FFFFFF" },
    });
    return NextResponse.json({
      restaurantId: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      status: restaurant.status,
      menuUrl,
      qrDataUrl,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
