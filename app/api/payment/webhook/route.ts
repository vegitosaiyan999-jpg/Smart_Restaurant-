import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/api";
import { db } from "@/lib/db";
import { markOrderPaid } from "@/lib/orders";
import { razorpayConfigured } from "@/lib/razorpay";

export const runtime = "nodejs";

type RazorpayWebhook = {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        method?: string;
        status?: string;
        notes?: Record<string, string>;
      };
    };
    qr_code?: { entity?: { id?: string } };
  };
};

function validSignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Razorpay calls this endpoint after a UPI payment is captured. The signature
 * is verified against the raw request body before any database work. Processing
 * is idempotent because markOrderPaid() can only flip a pending order once.
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    if (!validSignature(rawBody, request.headers.get("x-razorpay-signature"))) {
      return NextResponse.json(
        { error: "Invalid Razorpay signature", code: "INVALID_SIGNATURE" },
        { status: 400 },
      );
    }
    if (!razorpayConfigured()) {
      return NextResponse.json(
        { error: "Razorpay webhook secret is not configured" },
        { status: 503 },
      );
    }
    let event: RazorpayWebhook;
    try {
      event = JSON.parse(rawBody) as RazorpayWebhook;
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const paymentEntity = event.payload?.payment?.entity;
    const eventName = event.event ?? "";
    if (eventName === "payment.failed") {
      if (paymentEntity?.notes?.paymentId) {
        await db.payment.updateMany({
          where: {
            id: paymentEntity.notes.paymentId,
            provider: "RAZORPAY",
            status: "PENDING",
          },
          data: { status: "FAILED", rawPayload: event as Prisma.InputJsonValue },
        });
      }
      return NextResponse.json({ received: true, processed: false });
    }

    if (!["payment.captured", "qr_code.credited", "order.paid"].includes(eventName)) {
      return NextResponse.json({ received: true, processed: false });
    }
    if (!paymentEntity) {
      return NextResponse.json({ error: "Payment payload missing" }, { status: 400 });
    }

    // Resolve the local payment row from notes.paymentId, then by QR id, then by
    // orderId as a last resort (covers older QR codes / manually created records).
    const paymentIdFromNotes = paymentEntity.notes?.paymentId;
    const orderIdFromNotes = paymentEntity.notes?.orderId;
    let payment = paymentIdFromNotes
      ? await db.payment.findUnique({ where: { id: paymentIdFromNotes } })
      : null;
    if (payment && orderIdFromNotes && payment.orderId !== orderIdFromNotes) {
      payment = null;
    }
    if (!payment && paymentEntity.order_id) {
      payment = await db.payment.findFirst({
        where: { providerOrderId: paymentEntity.order_id, provider: "RAZORPAY" },
        orderBy: { createdAt: "desc" },
      });
    }
    if (!payment && event.payload?.qr_code?.entity?.id) {
      payment = await db.payment.findFirst({
        where: { providerOrderId: event.payload.qr_code.entity.id, provider: "RAZORPAY" },
        orderBy: { createdAt: "desc" },
      });
    }
    if (!payment && orderIdFromNotes) {
      payment = await db.payment.findFirst({
        where: { orderId: orderIdFromNotes, provider: "RAZORPAY", status: "PENDING" },
        orderBy: { createdAt: "desc" },
      });
    }

    if (!payment) {
      // A valid webhook for something we don't know about: acknowledge so
      // Razorpay doesn't retry forever, but flag it for investigation.
      console.warn("[razorpay] captured payment with no matching local payment", {
        razorpayPaymentId: paymentEntity.id,
        event: eventName,
      });
      return NextResponse.json({ received: true, processed: false });
    }

    const result = await markOrderPaid({
      orderId: payment.orderId,
      paymentId: payment.id,
      provider: "RAZORPAY",
      providerPaymentId: paymentEntity.id ?? event.payload?.qr_code?.entity?.id ?? null,
      method: paymentEntity.method ?? "upi",
      rawPayload: event as Prisma.InputJsonValue,
      actorType: "WEBHOOK",
    });
    void result;
    return NextResponse.json({ received: true, processed: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
