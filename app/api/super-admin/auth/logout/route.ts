import { NextResponse } from "next/server";
import { clearSuperAdminSessionCookie } from "@/lib/api";

export const runtime = "nodejs";

export async function POST() {
  return clearSuperAdminSessionCookie(NextResponse.json({ ok: true }));
}
