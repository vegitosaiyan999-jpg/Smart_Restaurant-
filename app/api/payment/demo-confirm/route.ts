import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, parseJson } from "@/lib/api";
import { confirmDemoPayment } from "@/lib/payments";

export const runtime = "nodejs";

const schema = z.object({
  orderId: z.string().min(1),
  trackingToken: z.string().min(1),
});

export async function POST(request: NextRequest) {
  try {
    const body = await parseJson(request, schema);
    const result = await confirmDemoPayment(body);
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
