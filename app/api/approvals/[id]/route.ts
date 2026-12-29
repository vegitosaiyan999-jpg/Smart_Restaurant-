import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { APPROVAL_INCLUDE, decideApproval, serializeApproval } from "@/lib/approvals";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const { id } = await context.params;
    const approval = await db.approvalRequest.findFirst({
      where: { id, restaurantId: staff.restaurantId },
      include: APPROVAL_INCLUDE,
    });
    if (!approval) throw new ApiError(404, "Approval request not found", "APPROVAL_NOT_FOUND");
    if (staff.role !== "OWNER" && approval.requestedById !== staff.id) {
      throw new ApiError(403, "You can only view your own approval requests", "FORBIDDEN");
    }
    return NextResponse.json({ approval: serializeApproval(approval) });
  } catch (error) {
    return handleRouteError(error);
  }
}

const schema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  note: z.string().trim().max(300).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const approval = await decideApproval({
      approvalId: id,
      owner,
      decision: body.decision,
      note: body.note,
    });
    return NextResponse.json({ approval: serializeApproval(approval) });
  } catch (error) {
    return handleRouteError(error);
  }
}
