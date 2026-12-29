import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { verifyToken } from "@/lib/jwt";
import { triggerPrivateReviewAlert } from "@/lib/notifications";
import { emitRealtime, REALTIME } from "@/lib/realtime";
import { serializeReview } from "@/lib/serializers";

export const runtime = "nodejs";

const createSchema = z.object({
  orderId: z.string().min(1),
  trackingToken: z.string().min(1),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(600).optional(),
  customerName: z.string().trim().max(80).optional(),
});

/**
 * Reviews require the order's tracking token so only the guest who received the
 * order can review it. Ratings of 1–3 are stored as private recovery cases and
 * are sent to the owner via the private-review n8n webhook — never shown publicly.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, createSchema);
    const token = await verifyToken(body.trackingToken);
    if (!token || token.type !== "track" || token.oid !== body.orderId) {
      throw new ApiError(403, "This review link is not valid for that order", "REVIEW_DENIED");
    }
    const order = await db.order.findUnique({ where: { id: body.orderId } });
    if (!order) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
    const reviewable =
      ["SERVED", "PAID"].includes(order.status) || order.paymentStatus === "PAID";
    if (!reviewable) {
      throw new ApiError(
        409,
        "You can leave a review after your order has been served or collected.",
        "ORDER_NOT_FINISHED",
      );
    }
    const existing = await db.review.findUnique({ where: { orderId: order.id } });
    if (existing) {
      throw new ApiError(409, "You've already shared feedback for this order.", "ALREADY_REVIEWED");
    }
    const isPrivate = body.rating <= 3;
    const review = await db.review.create({
      data: {
        restaurantId: order.restaurantId,
        orderId: order.id,
        tableId: order.tableId,
        rating: body.rating,
        comment: body.comment?.trim() || null,
        customerName: body.customerName?.trim() || order.customerName || null,
        isPrivate,
      },
      include: {
        order: { select: { orderNumber: true } },
        table: { select: { name: true } },
      },
    });
    if (isPrivate) {
      await triggerPrivateReviewAlert(review.id);
      void emitRealtime([REALTIME.owners(review.restaurantId)], "review:private", {
        reviewId: review.id,
        rating: review.rating,
      });
    }
    return NextResponse.json(
      {
        review: serializeReview(review),
        private: isPrivate,
        message: isPrivate
          ? "Thank you for telling us. The owner will follow up privately."
          : "Thank you for the lovely review!",
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET(request: NextRequest) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const scope = request.nextUrl.searchParams.get("scope") ?? "all";
    const reviews = await db.review.findMany({
      where: {
        restaurantId: owner.restaurantId,
        ...(scope === "private" ? { isPrivate: true } : {}),
        ...(scope === "public" ? { isPrivate: false } : {}),
        ...(scope === "needs-action" ? { isPrivate: true, actionTakenAt: null } : {}),
      },
      include: {
        order: { select: { orderNumber: true } },
        table: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
    });
    return NextResponse.json({ reviews: reviews.map(serializeReview) });
  } catch (error) {
    return handleRouteError(error);
  }
}
