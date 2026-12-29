import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { ApiError } from "./api";
import { db } from "./db";
import { ORDER_INCLUDE } from "./order-include";
import { D, calculateTotals, percentOfSubtotal, round2 } from "./money";
import { emitRealtime, REALTIME } from "./realtime";
import { serializeOrder, serializeOrderForGuest } from "./serializers";
import type { OrderActor } from "./orders";

export type DiscountInput = {
  type: "PERCENT" | "AMOUNT";
  value: number;
  reason: string;
};

export function computeDiscount(
  subtotal: Prisma.Decimal,
  input: DiscountInput,
): { discountAmount: Prisma.Decimal; percent: Prisma.Decimal } {
  if (input.type === "PERCENT") {
    if (input.value <= 0 || input.value > 100) {
      throw new ApiError(422, "Percentage discount must be between 0 and 100", "INVALID_DISCOUNT");
    }
    const percent = round2(input.value);
    return {
      discountAmount: round2(subtotal.mul(percent).div(100)),
      percent,
    };
  }
  const amount = round2(input.value);
  if (amount.lte(0) || amount.gt(subtotal)) {
    throw new ApiError(
      422,
      "Discount amount must be positive and no more than the subtotal",
      "INVALID_DISCOUNT",
    );
  }
  return { discountAmount: amount, percent: percentOfSubtotal(subtotal, amount) };
}

function approvalMatches(
  payload: unknown,
  input: DiscountInput,
): boolean {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  return (
    p.type === input.type &&
    Number(p.value) === Number(input.value) &&
    String(p.reason ?? "").trim() === input.reason.trim()
  );
}

/**
 * Applies or replaces an order discount. Above 15% requires either the owner's
 * PIN or an owner-approved request (for a non-owner). Every application writes
 * a DiscountLog row; the owner PIN itself is never stored or logged.
 */
export async function applyOrderDiscount(input: {
  orderId: string;
  staff: OrderActor;
  discount: DiscountInput;
  ownerPin?: string | null;
  approvalId?: string | null;
}): Promise<{
  order: ReturnType<typeof serializeOrder>;
  discount: { discountAmount: number; percent: number; subtotal: number; taxAmount: number; total: number };
}> {
  const { staff } = input;
  if (!["OWNER", "MANAGER"].includes(staff.role)) {
    throw new ApiError(403, "Only a manager or owner can apply discounts", "FORBIDDEN");
  }
  const discount: DiscountInput = {
    type: input.discount.type,
    value: round2(input.discount.value).toNumber(),
    reason: input.discount.reason.trim(),
  };
  if (discount.reason.length < 3) {
    throw new ApiError(422, "Add a short reason for the discount", "REASON_REQUIRED");
  }

  const order = await db.order.findFirst({
    where: { id: input.orderId, restaurantId: staff.restaurantId },
    include: { restaurant: { include: { settings: true } } },
  });
  if (!order) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
  if (order.status === "CANCELLED") {
    throw new ApiError(409, "A voided order cannot be discounted", "ORDER_CANCELLED");
  }
  if (order.paymentStatus === "PAID") {
    throw new ApiError(
      409,
      "This order is already paid. Discounts can only be applied before payment.",
      "ALREADY_PAID",
    );
  }

  const { discountAmount, percent } = computeDiscount(order.subtotal, discount);
  const needsApproval = percent.gt(15);
  let ownerPinUsed = false;
  let approvalId: string | null = null;

  if (needsApproval && staff.role !== "OWNER") {
    if (input.ownerPin) {
      const valid = await bcrypt.compare(
        input.ownerPin,
        order.restaurant.settings?.ownerPinHash ?? "",
      );
      if (!valid) {
        throw new ApiError(
          403,
          "That Owner PIN is not correct. Ask the owner to approve on their dashboard instead.",
          "OWNER_APPROVAL_REQUIRED",
          { requiredPercent: 15 },
        );
      }
      ownerPinUsed = true;
    } else if (input.approvalId) {
      const approval = await db.approvalRequest.findFirst({
        where: { id: input.approvalId, restaurantId: staff.restaurantId, orderId: order.id },
      });
      if (
        !approval ||
        approval.status !== "APPROVED" ||
        approval.expiresAt.getTime() < Date.now() ||
        approval.type !== "DISCOUNT" ||
        !approvalMatches(approval.payload, discount)
      ) {
        throw new ApiError(
          403,
          "That owner approval is no longer valid for this discount. Request a fresh approval.",
          "OWNER_APPROVAL_REQUIRED",
          { requiredPercent: 15 },
        );
      }
      approvalId = approval.id;
    } else {
      throw new ApiError(
        403,
        "Discounts over 15% need the Owner PIN or an approved request from the owner.",
        "OWNER_APPROVAL_REQUIRED",
        { requiredPercent: 15 },
      );
    }
  }

  const updated = await db.$transaction(async (tx) => {
    if (approvalId) {
      // Consumption is atomic: the same approval cannot back two discounts.
      const consumed = await tx.approvalRequest.updateMany({
        where: { id: approvalId, status: "APPROVED", expiresAt: { gt: new Date() } },
        data: { status: "USED", decidedAt: new Date() },
      });
      if (consumed.count !== 1) {
        throw new ApiError(
          403,
          "That owner approval has just been used or expired. Request a fresh approval.",
          "OWNER_APPROVAL_REQUIRED",
        );
      }
    }
    const locked = await tx.order.findUnique({ where: { id: order.id } });
    if (!locked || locked.status === "CANCELLED" || locked.paymentStatus === "PAID") {
      throw new ApiError(409, "This order changed and can no longer be discounted.", "STALE_ORDER");
    }
    const totals = calculateTotals({
      subtotal: locked.subtotal,
      discountAmount,
      taxRatePercent: locked.taxRatePercent,
      deliveryCharge: locked.deliveryCharge,
    });
    await tx.order.update({
      where: { id: locked.id },
      data: {
        discountAmount: totals.discountAmount,
        taxAmount: totals.taxAmount,
        total: totals.total,
      },
    });
    await tx.discountLog.create({
      data: {
        restaurantId: staff.restaurantId,
        orderId: locked.id,
        staffId: staff.id,
        type: discount.type,
        value: new D(discount.value),
        discountAmount: totals.discountAmount,
        percent,
        reason: discount.reason,
        ownerPinOverride: ownerPinUsed,
        approvalId,
      },
    });
    return totals;
  });

  const full = await db.order.findUniqueOrThrow({
    where: { id: order.id },
    include: ORDER_INCLUDE,
  });
  const serialized = serializeOrder(full);
  void emitRealtime(
    [
      REALTIME.staff(full.restaurantId),
      REALTIME.kds(full.restaurantId),
      REALTIME.order(full.restaurantId, order.id),
      REALTIME.track(full.restaurantId, order.id),
    ],
    "order:updated",
    { orderId: order.id, order: serializeOrderForGuest(full) },
  );

  return {
    order: serialized,
    discount: {
      discountAmount: updated.discountAmount.toNumber(),
      percent: percent.toNumber(),
      subtotal: updated.subtotal.toNumber(),
      taxAmount: updated.taxAmount.toNumber(),
      total: updated.total.toNumber(),
    },
  };
}

/** Manager asks the owner to approve a >15% discount. Approval lives for 15 minutes. */
export async function requestDiscountApproval(input: {
  orderId: string;
  staff: OrderActor;
  discount: DiscountInput;
}) {
  if (!["MANAGER", "OWNER"].includes(input.staff.role)) {
    throw new ApiError(403, "Only a manager can request a discount approval", "FORBIDDEN");
  }
  const discount: DiscountInput = {
    type: input.discount.type,
    value: round2(input.discount.value).toNumber(),
    reason: input.discount.reason.trim(),
  };
  if (discount.reason.length < 3) {
    throw new ApiError(422, "Add a short reason for the discount", "REASON_REQUIRED");
  }
  const order = await db.order.findFirst({
    where: { id: input.orderId, restaurantId: input.staff.restaurantId },
  });
  if (!order) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
  if (order.status === "CANCELLED") {
    throw new ApiError(409, "A voided order cannot be discounted", "ORDER_CANCELLED");
  }
  if (order.paymentStatus === "PAID") {
    throw new ApiError(409, "This order is already paid.", "ALREADY_PAID");
  }
  const { percent } = computeDiscount(order.subtotal, discount);
  if (!percent.gt(15)) {
    throw new ApiError(
      422,
      "Approval is only needed for discounts above 15%. This one can be applied directly.",
      "NO_APPROVAL_NEEDED",
    );
  }

  const now = new Date();
  const approval = await db.$transaction(async (tx) => {
    await tx.approvalRequest.updateMany({
      where: { orderId: order.id, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
    return tx.approvalRequest.create({
      data: {
        restaurantId: input.staff.restaurantId,
        orderId: order.id,
        requestedById: input.staff.id,
        type: "DISCOUNT",
        payload: discount,
        status: "PENDING",
        expiresAt: new Date(now.getTime() + 15 * 60_000),
      },
      include: {
        order: { select: { orderNumber: true, total: true, table: { select: { name: true } } } },
        requestedBy: { select: { name: true } },
        decidedBy: { select: { name: true } },
      },
    });
  });
  void emitRealtime(REALTIME.owners(approval.restaurantId), "approval:request", {
    approvalId: approval.id,
    orderNumber: order.orderNumber,
  });
  return approval;
}
