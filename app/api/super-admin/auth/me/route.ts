import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireSuperAdmin } from "@/lib/api";
import { signSuperAdminToken } from "@/lib/jwt";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const admin = await requireSuperAdmin(request);
    // Re-issue a token so the client can refresh its in-memory copy after a reload.
    const token = await signSuperAdminToken({
      id: admin.id,
      name: admin.name,
      email: admin.email,
      tokenVersion: admin.tokenVersion,
    });
    return NextResponse.json({
      admin: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        isActive: admin.isActive,
        lastLoginAt: admin.lastLoginAt?.toISOString() ?? null,
      },
      token,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
