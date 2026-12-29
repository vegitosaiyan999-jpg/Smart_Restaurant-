import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  handleRouteError,
  parseJson,
  requireSuperAdmin,
} from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/super-admin";

export const runtime = "nodejs";

const schema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

/** Change the signed-in Super Admin's own password. Bumps tokenVersion so all
 *  existing sessions (including this one) must re-authenticate with the new password. */
export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireSuperAdmin(request);
    const body = await parseJson(request, schema);
    const valid = await bcrypt.compare(body.currentPassword, admin.passwordHash);
    if (!valid) {
      throw new ApiError(401, "Current password is incorrect", "INVALID_PASSWORD");
    }
    const passwordHash = await bcrypt.hash(body.newPassword, 10);
    await db.superAdmin.update({
      where: { id: admin.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await logActivity({
      adminUserId: admin.id,
      action: "super_admin.password_changed",
      description: `Super Admin "${admin.email}" changed their own password. All sessions were invalidated.`,
    });
    return NextResponse.json({
      ok: true,
      message: "Password updated. Please sign in again with your new password.",
      // The caller's current token is now stale (version bumped).
      sessionInvalidated: true,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
