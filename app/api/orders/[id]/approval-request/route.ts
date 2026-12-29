import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { serializeApproval } from "@/lib/approvals";
import { requestDiscountApproval } from "@/lib/discounts";

export const runtime = "nodejs";

const schema = z.object({
  type: z.enum(["PERCENT", "AMOUNT"]),
  value: z.coerce.number().positive().max(1_000_000),
  reason: z.string().trim().min(3).max(300),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["MANAGER", "OWNER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const approval = await requestDiscountApproval({
      orderId: id,
      staff,
      discount: body,
    });
    return NextResponse.json({ approval: serializeApproval(approval) }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
