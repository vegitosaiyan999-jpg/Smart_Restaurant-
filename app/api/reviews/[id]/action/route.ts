import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { serializeReview } from "@/lib/serializers";

export const runtime = "nodejs";

const schema = z.object({ actionNote: z.string().trim().max(500).optional() });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const existing = await db.review.findFirst({
      where: { id, restaurantId: owner.restaurantId },
    });
    if (!existing) throw new ApiError(404, "Review not found", "REVIEW_NOT_FOUND");
    if (!existing.isPrivate) {
      throw new ApiError(422, "Only private recovery reviews need an action mark.", "NOT_PRIVATE");
    }
    const review = await db.review.update({
      where: { id },
      data: {
        actionTakenAt: new Date(),
        actionNote: body.actionNote?.trim() || existing.actionNote,
        actionByStaffId: owner.id,
      },
      include: {
        order: { select: { orderNumber: true } },
        table: { select: { name: true } },
      },
    });
    return NextResponse.json({ review: serializeReview(review) });
  } catch (error) {
    return handleRouteError(error);
  }
}
