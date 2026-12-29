import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "@/lib/api";
import { retryDueAutomations } from "@/lib/automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Vercel Cron (or any scheduler) hits this route every minute. It delivers the
 * single retry for webhook outbox rows whose first n8n attempt failed.
 * Protect with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  const auth = request.headers.get("authorization");
  const bearer = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
  if (!safeEqual(bearer ?? request.headers.get("x-cron-secret"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await retryDueAutomations(25);
  return NextResponse.json({ ok: true, ...result, at: new Date().toISOString() });
}
