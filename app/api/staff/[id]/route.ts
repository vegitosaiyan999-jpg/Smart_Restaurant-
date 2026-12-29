import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { serializeStaff } from "@/lib/serializers";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(["OWNER", "MANAGER", "CASHIER", "KITCHEN"]).optional(),
  password: z.union([z.literal(""), z.string().min(8).max(200)]).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const target = await db.staff.findFirst({
      where: { id, restaurantId: owner.restaurantId },
    });
    if (!target) return NextResponse.json({ error: "Staff member not found" }, { status: 404 });

    const demotingOwner =
      target.role === "OWNER" &&
      ((body.role && body.role !== "OWNER") || body.isActive === false);
    if (demotingOwner) {
      const otherOwners = await db.staff.count({
        where: {
          restaurantId: owner.restaurantId,
          role: "OWNER",
          isActive: true,
          id: { not: target.id },
        },
      });
      if (otherOwners === 0) {
        return NextResponse.json(
          {
            error: "Keep at least one active owner account.",
            code: "LAST_OWNER",
          },
          { status: 409 },
        );
      }
    }

    const updated = await db.staff.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.role !== undefined ? { role: body.role } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.password
          ? {
              passwordHash: await bcrypt.hash(body.password, 10),
              // Invalidate existing sessions on password reset.
              tokenVersion: { increment: 1 },
            }
          : {}),
      },
    });
    return NextResponse.json({ staff: serializeStaff(updated) });
  } catch (error) {
    return handleRouteError(error);
  }
}
