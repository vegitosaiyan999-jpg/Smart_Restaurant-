import type { Prisma } from "@prisma/client";
import { ApiError } from "./api";
import { db } from "./db";
import { emitRealtime, REALTIME } from "./realtime";

export const APPROVAL_INCLUDE = {
  order: {
    select: {
      orderNumber: true,
      total: true,
      table: { select: { name: true } },
    },
  },
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
} satisfies Prisma.ApprovalRequestInclude;

export type FullApproval = Prisma.ApprovalRequestGetPayload<{
  include: typeof APPROVAL_INCLUDE;
}>;

export function serializeApproval(approval: FullApproval) {
  return {
    id: approval.id,
    orderId: approval.orderId,
    type: approval.type,
    payload: approval.payload,
    status: approval.status,
    decidedAt: approval.decidedAt?.toISOString() ?? null,
    expiresAt: approval.expiresAt.toISOString(),
    note: approval.note,
    createdAt: approval.createdAt.toISOString(),
    orderNumber: approval.order?.orderNumber,
    orderTotal: approval.order ? Number(approval.order.total) : undefined,
    tableName: approval.order?.table?.name ?? null,
    requestedByName: approval.requestedBy?.name,
    decidedByName: approval.decidedBy?.name,
  };
}

export async function decideApproval(input: {
  approvalId: string;
  owner: { id: string; restaurantId: string };
  decision: "APPROVED" | "REJECTED";
  note?: string | null;
}): Promise<FullApproval> {
  const approval = await db.approvalRequest.findFirst({
    where: { id: input.approvalId, restaurantId: input.owner.restaurantId },
  });
  if (!approval) throw new ApiError(404, "Approval request not found", "APPROVAL_NOT_FOUND");
  if (approval.status !== "PENDING") {
    throw new ApiError(409, "This approval request has already been decided.", "APPROVAL_ALREADY_DECIDED");
  }
  const now = new Date();
  if (approval.expiresAt.getTime() <= now.getTime()) {
    await db.approvalRequest.update({
      where: { id: approval.id },
      data: { status: "EXPIRED" },
    });
    throw new ApiError(409, "That approval request has expired.", "APPROVAL_EXPIRED");
  }

  const updated = await db.approvalRequest.update({
    where: { id: approval.id },
    data: {
      status: input.decision,
      decidedById: input.owner.id,
      decidedAt: now,
      note: input.note?.trim() || null,
      // Give the manager a fresh 10-minute window to actually apply an approved discount.
      ...(input.decision === "APPROVED"
        ? { expiresAt: new Date(now.getTime() + 10 * 60_000) }
        : {}),
    },
    include: APPROVAL_INCLUDE,
  });
  const serialized = serializeApproval(updated);
  void emitRealtime(
    [REALTIME.owners(updated.restaurantId), REALTIME.staff(updated.restaurantId)],
    "approval:decided",
    serialized,
  );
  return updated;
}
