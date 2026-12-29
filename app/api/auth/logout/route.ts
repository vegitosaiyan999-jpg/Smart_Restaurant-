import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, optionalStaff } from "@/lib/api";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  // Invalidate the current session server-side (not just the browser cookie) so a
  // reused or stolen token is rejected immediately after logout.
  const staff = await optionalStaff(request);
  if (staff) {
    await db.staff.update({
      where: { id: staff.id },
      data: { tokenVersion: { increment: 1 } },
    });
  }
  return clearSessionCookie(NextResponse.json({ ok: true }));
}
