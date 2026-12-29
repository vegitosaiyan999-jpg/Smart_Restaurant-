import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  applySessionCookie,
  handleRouteError,
  parseJson,
} from "@/lib/api";
import { db } from "@/lib/db";
import { homeForRole } from "@/lib/auth";
import { signStaffToken } from "@/lib/jwt";
import { serializeStaff } from "@/lib/serializers";

export const runtime = "nodejs";

const schema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
});

// A valid bcrypt hash used to keep response timing similar when the email is unknown.
const DUMMY_HASH = "$2b$10$O.NO/ZIXxr0u0lf4H.yT0uK/bEEwt7TCXqzxK0PqNv4RuAnz8eGCi";

export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, schema);
    const email = body.email.toLowerCase();
    const staff = await db.staff.findUnique({ where: { email } });
    const valid = await bcrypt.compare(
      body.password,
      staff?.passwordHash ?? DUMMY_HASH,
    );
    if (!staff || !valid || !staff.isActive) {
      throw new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }
    const token = await signStaffToken({
      id: staff.id,
      role: staff.role,
      restaurantId: staff.restaurantId,
      name: staff.name,
      email: staff.email,
      tokenVersion: staff.tokenVersion,
    });
    const response = NextResponse.json({
      token,
      user: serializeStaff(staff),
      redirectTo: homeForRole(staff.role),
    });
    return applySessionCookie(response, token);
  } catch (error) {
    return handleRouteError(error);
  }
}
