import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson, requireStaff } from "@/lib/api";
import { transitionOrderStatus } from "@/lib/orders";

export const runtime = "nodejs";

const schema = z.object({
  status: z.enum(["PREPARING", "READY", "SERVED"]),
  clientActionId: z.string().trim().min(6).max(100).optional(),
  note: z.string().trim().max(240).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request);
    const { id } = await context.params;
    const body = await parseJson(request, schema);
    const result = await transitionOrderStatus({
      orderId: id,
      staff,
      to: body.status,
      clientActionId: body.clientActionId,
      note: body.note,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
