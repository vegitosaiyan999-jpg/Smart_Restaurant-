import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { applyOrderDiscount } from "@/lib/discounts";

export const runtime = "nodejs";

const schema = z.object({
  type: z.enum(["PERCENT", "AMOUNT"]),
  value: z.coerce.number().positive().max(1_000_000),
  reason: z.string().trim().min(3).max(300),
  ownerPin: z.string().regex(/^\d{4}$/).optional(),
  approvalId: z.string().min(1).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER"]);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const result = await applyOrderDiscount({
      orderId: id,
      staff,
      discount: { type: body.type, value: body.value, reason: body.reason },
      ownerPin: body.ownerPin,
      approvalId: body.approvalId,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
