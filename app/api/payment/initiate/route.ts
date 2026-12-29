import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, optionalStaff, parseJson } from "@/lib/api";
import { initiatePayment } from "@/lib/payments";

export const runtime = "nodejs";

const schema = z.object({
  orderId: z.string().min(1),
  trackingToken: z.string().min(1).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, schema);
    const staff = await optionalStaff(request);
    const payment = await initiatePayment({
      orderId: body.orderId,
      trackingToken: body.trackingToken,
      staff,
    });
    return NextResponse.json({ payment });
  } catch (error) {
    return handleRouteError(error);
  }
}
