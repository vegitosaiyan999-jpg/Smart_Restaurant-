import { NextRequest, NextResponse } from "next/server";
import { handleRouteError, requireStaff } from "@/lib/api";
import { APPROVAL_INCLUDE, serializeApproval } from "@/lib/approvals";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const owner = await requireStaff(request, ["OWNER"]);
    const status = request.nextUrl.searchParams.get("status") ?? "PENDING";
    const valid = ["PENDING", "APPROVED", "REJECTED", "USED", "EXPIRED"];
    const approvals = await db.approvalRequest.findMany({
      where: {
        restaurantId: owner.restaurantId,
        ...(status !== "ALL" && valid.includes(status)
          ? { status: status as "PENDING" | "APPROVED" | "REJECTED" | "USED" | "EXPIRED" }
          : {}),
        ...(status === "PENDING" ? { expiresAt: { gt: new Date() } } : {}),
      },
      include: APPROVAL_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ approvals: approvals.map(serializeApproval) });
  } catch (error) {
    return handleRouteError(error);
  }
}
