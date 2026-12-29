import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { signStaffToken } from "@/lib/jwt";
import { serializeStaff } from "@/lib/serializers";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const staff = await requireStaff(request);
    // Re-issuing a staff token here gives the Socket.io client a fresh credential
    // after a full page reload while the original httpOnly cookie remains the source of truth.
    const token = await signStaffToken({
      id: staff.id,
      role: staff.role,
      restaurantId: staff.restaurantId,
      name: staff.name,
      email: staff.email,
    });
    return NextResponse.json({ user: serializeStaff(staff), token });
  } catch (error) {
    return handleRouteError(error);
  }
}
