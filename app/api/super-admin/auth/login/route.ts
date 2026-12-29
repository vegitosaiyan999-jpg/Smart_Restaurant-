import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ApiError,
  applySuperAdminSessionCookie,
  getClientIp,
  handleRouteError,
  parseJson,
} from "@/lib/api";
import { db } from "@/lib/db";
import { signSuperAdminToken } from "@/lib/jwt";
import { rateLimit, resetRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const schema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
});

// A valid bcrypt hash so a missing account still costs a comparison (timing safety).
const DUMMY_HASH = "$2b$10$O.NO/ZIXxr0u0lf4H.yT0uK/bEEwt7TCXqzxK0PqNv4RuAnz8eGCi";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const limit = rateLimit(`super-admin-login:${ip}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      throw new ApiError(
        429,
        "Too many sign-in attempts. Please wait a few minutes and try again.",
        "RATE_LIMITED",
        { retryAfterSeconds: Math.ceil(limit.retryAfterMs / 1000) },
      );
    }

    const body = await parseJson(request, schema);
    const email = body.email.toLowerCase();
    const admin = await db.superAdmin.findUnique({ where: { email } });
    const valid = await bcrypt.compare(body.password, admin?.passwordHash ?? DUMMY_HASH);
    if (!admin || !valid || !admin.isActive) {
      throw new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }

    const token = await signSuperAdminToken({
      id: admin.id,
      name: admin.name,
      email: admin.email,
      tokenVersion: admin.tokenVersion,
    });
    await db.superAdmin.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });
    resetRateLimit(`super-admin-login:${ip}`);

    const response = NextResponse.json({
      token,
      admin: { id: admin.id, name: admin.name, email: admin.email },
      redirectTo: "/super-admin",
    });
    return applySuperAdminSessionCookie(response, token);
  } catch (error) {
    return handleRouteError(error);
  }
}
