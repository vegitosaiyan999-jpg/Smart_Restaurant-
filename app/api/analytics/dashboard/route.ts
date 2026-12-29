import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { getDashboardAnalytics, type AnalyticsRange } from "@/lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const raw = request.nextUrl.searchParams.get("range") ?? "7d";
    const range: AnalyticsRange = ["today", "7d", "30d"].includes(raw)
      ? (raw as AnalyticsRange)
      : "7d";
    const analytics = await getDashboardAnalytics(owner.restaurantId, range);
    return NextResponse.json(analytics);
  } catch (error) {
    return handleRouteError(error);
  }
}
