import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { db } from "./db";
import {
  verifyToken,
  type StaffRole,
  type StaffTokenPayload,
  type SuperAdminTokenPayload,
} from "./jwt";
import {
  contractRemainingDays,
  deriveRestaurantStatus,
  inaccessibilityMessage,
  isRestaurantAccessible,
} from "./tenancy";

export const SESSION_COOKIE = "sro_token";
export const SUPER_ADMIN_SESSION_COOKIE = "sro_super_token";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorResponse(
  status: number,
  message: string,
  code?: string,
  extra?: Record<string, unknown>,
) {
  return NextResponse.json(
    { error: message, ...(code ? { code } : {}), ...(extra ?? {}) },
    { status },
  );
}

export function handleRouteError(error: unknown) {
  if (error instanceof ApiError) {
    return errorResponse(error.status, error.message, error.code, error.extra);
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    const path = first?.path.join(".");
    return errorResponse(
      422,
      first ? `${path ? `${path}: ` : ""}${first.message}` : "Invalid request",
      "VALIDATION_ERROR",
      { issues: error.issues.map((i) => ({ path: i.path, message: i.message })) },
    );
  }
  console.error("[api] unhandled error", error);
  return errorResponse(500, "Unexpected server error", "INTERNAL_ERROR");
}

export async function parseJson<T>(
  request: NextRequest,
  schema: ZodType<T>,
): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON", "BAD_JSON");
  }
  return schema.parse(body);
}

function bearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim();
  }
  return null;
}

export async function optionalStaff(request: NextRequest) {
  const token =
    bearerToken(request) ?? request.cookies.get(SESSION_COOKIE)?.value ?? null;
  const payload = await verifyToken<StaffTokenPayload>(token);
  if (!payload || payload.type !== "staff") return null;
  const staff = await db.staff.findUnique({
    where: { id: payload.sub },
    include: {
      restaurant: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          isActive: true,
          contractStartDate: true,
          contractExpiryDate: true,
        },
      },
    },
  });
  if (!staff || !staff.isActive) return null;
  // Session invalidation: a token whose version no longer matches the account
  // (e.g. after a password reset) is rejected immediately.
  if ((payload.ver ?? 0) !== staff.tokenVersion) return null;
  const derived = deriveRestaurantStatus(staff.restaurant);
  return {
    ...staff,
    access: {
      derived,
      accessible: isRestaurantAccessible(derived),
      remainingDays: contractRemainingDays(staff.restaurant),
    },
  };
}

export async function requireStaff(request: NextRequest, roles?: StaffRole[]) {
  const staff = await optionalStaff(request);
  if (!staff) {
    throw new ApiError(401, "Please sign in to continue", "UNAUTHENTICATED");
  }
  if (roles && !roles.includes(staff.role as StaffRole)) {
    throw new ApiError(
      403,
      "Your role does not have access to this action",
      "FORBIDDEN",
    );
  }
  // Server-side contract/status enforcement on every protected request.
  if (!staff.access.accessible) {
    throw new ApiError(
      403,
      inaccessibilityMessage(staff.access.derived),
      `RESTAURANT_${staff.access.derived}`,
    );
  }
  return staff;
}

/** Throw a specific error when a restaurant is suspended / expired / deleted. */
export async function assertRestaurantAccessible(restaurantId: string) {
  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      status: true,
      isActive: true,
      contractStartDate: true,
      contractExpiryDate: true,
    },
  });
  if (!restaurant) {
    throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
  }
  const derived = deriveRestaurantStatus(restaurant);
  if (!isRestaurantAccessible(derived)) {
    throw new ApiError(
      403,
      inaccessibilityMessage(derived),
      `RESTAURANT_${derived}`,
    );
  }
  return {
    restaurant,
    derived,
    accessible: true,
    remainingDays: contractRemainingDays(restaurant),
  };
}

export async function optionalSuperAdmin(request: NextRequest) {
  const token =
    bearerToken(request) ??
    request.cookies.get(SUPER_ADMIN_SESSION_COOKIE)?.value ??
    null;
  const payload = await verifyToken<SuperAdminTokenPayload>(token);
  if (!payload || payload.type !== "superadmin") return null;
  const admin = await db.superAdmin.findUnique({ where: { id: payload.sub } });
  if (!admin || !admin.isActive) return null;
  if ((payload.ver ?? 0) !== admin.tokenVersion) return null;
  return admin;
}

export async function requireSuperAdmin(request: NextRequest) {
  const admin = await optionalSuperAdmin(request);
  if (!admin) {
    throw new ApiError(
      401,
      "Super Admin authentication required",
      "UNAUTHENTICATED",
    );
  }
  return admin;
}

export function safeEqual(a: string | null, b: string | undefined): boolean {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function requireInternal(request: NextRequest) {
  if (!safeEqual(request.headers.get("x-internal-key"), process.env.INTERNAL_API_KEY)) {
    throw new ApiError(401, "Invalid internal key", "FORBIDDEN");
  }
}

export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return request.headers.get("x-real-ip") ?? "local";
}

export function cookieIsSecure(): boolean {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https://");
}

export function applySessionCookie(response: NextResponse, token: string) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieIsSecure(),
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  return response;
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieIsSecure(),
    path: "/",
    maxAge: 0,
  });
  return response;
}

export function applySuperAdminSessionCookie(
  response: NextResponse,
  token: string,
) {
  response.cookies.set(SUPER_ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieIsSecure(),
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  return response;
}

export function clearSuperAdminSessionCookie(response: NextResponse) {
  response.cookies.set(SUPER_ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieIsSecure(),
    path: "/",
    maxAge: 0,
  });
  return response;
}
