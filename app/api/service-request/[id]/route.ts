import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { emitRealtime, REALTIME } from "@/lib/realtime";
import { serializeServiceRequest } from "@/lib/serializers";

export const runtime = "nodejs";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER", "CASHIER"]);
    const { id } = await context.params;
    const existing = await db.serviceRequest.findFirst({
      where: { id, restaurantId: staff.restaurantId },
    });
    if (!existing) return NextResponse.json({ error: "Request not found" }, { status: 404 });
    const updated = await db.serviceRequest.update({
      where: { id },
      data:
        existing.status === "PENDING"
          ? { status: "RESOLVED", resolvedAt: new Date(), resolvedById: staff.id }
          : {},
      include: { table: { select: { name: true } } },
    });
    const serialized = serializeServiceRequest(updated);
    if (existing.status === "PENDING") {
      void emitRealtime([REALTIME.staff(staff.restaurantId), REALTIME.owners(staff.restaurantId)], "service:resolved", serialized);
    }
    return NextResponse.json({ request: serialized });
  } catch (error) {
    return handleRouteError(error);
  }
}
