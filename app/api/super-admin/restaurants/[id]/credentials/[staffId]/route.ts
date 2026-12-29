import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import {
  ApiError,
  handleRouteError,
  parseJson,
  requireSuperAdmin,
} from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity, serializeAdminStaff } from "@/lib/super-admin";

export const runtime = "nodejs";

const schema = z.object({
  password: z.string().min(8).max(200).optional(),
  email: z.string().trim().email().max(200).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
  generatePassword: z.boolean().optional(),
  revokeSessions: z.boolean().optional(),
});

/** Reset / change a dashboard credential. A password change immediately
 *  invalidates existing sessions (tokenVersion bump) and is audit-logged. */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; staffId: string }> },
) {
  try {
    const admin = await requireSuperAdmin(request);
    const { id, staffId } = await context.params;
    // Tenant-scoped lookup: this staff member must belong to THIS restaurant.
    const staff = await db.staff.findFirst({
      where: { id: staffId, restaurantId: id },
    });
    if (!staff) {
      throw new ApiError(404, "Staff account not found", "STAFF_NOT_FOUND");
    }
    const body = await parseJson(request, schema);

    let generatedPassword: string | null = null;
    let passwordHash = staff.passwordHash;
    const passwordChanged =
      Boolean(body.password) || Boolean(body.generatePassword);

    if (body.password) {
      passwordHash = await bcrypt.hash(body.password, 10);
    } else if (body.generatePassword) {
      generatedPassword = String(randomInt(10_000_000, 99_999_999));
      passwordHash = await bcrypt.hash(generatedPassword, 10);
    }

    if (body.email) {
      const email = body.email.toLowerCase();
      if (email !== staff.email) {
        const taken = await db.staff.findUnique({ where: { email } });
        if (taken && taken.id !== staff.id) {
          throw new ApiError(
            409,
            "That login email is already in use by another account.",
            "EMAIL_TAKEN",
          );
        }
      }
    }

    // Bump tokenVersion whenever the password changes or sessions are explicitly
    // revoked, so previously-issued JWTs stop working without a re-login.
    const bumpSessions = passwordChanged || Boolean(body.revokeSessions);

    const updated = await db.staff.update({
      where: { id: staff.id },
      data: {
        passwordHash,
        ...(body.email ? { email: body.email.toLowerCase() } : {}),
        ...(body.name ? { name: body.name } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(bumpSessions ? { tokenVersion: { increment: 1 } } : {}),
      },
    });

    const actions: string[] = [];
    if (passwordChanged) actions.push("password reset");
    if (body.email) actions.push("email changed");
    if (body.name) actions.push("name changed");
    if (body.isActive !== undefined)
      actions.push(body.isActive ? "account enabled" : "account disabled");
    if (bumpSessions) actions.push("existing sessions revoked");

    await logActivity({
      adminUserId: admin.id,
      restaurantId: id,
      action: "credentials.updated",
      description: `Updated ${staff.role} account "${updated.email}": ${actions.join(", ") || "no changes"}.`,
    });

    return NextResponse.json({
      staff: serializeAdminStaff(updated),
      // Shown once; never stored or returned again in plaintext.
      generatedPassword,
      message: passwordChanged
        ? "Password updated. The old password and existing sessions no longer work."
        : "Account updated.",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
