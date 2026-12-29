import { randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { ApiError } from "./api";
import { db } from "./db";
import { D } from "./money";
import { authorizeOrderAccess, markOrderPaid, type OrderActor } from "./orders";
import { createRazorpayQr, razorpayConfigured } from "./razorpay";
import {
  deriveRestaurantStatus,
  inaccessibilityMessage,
  isRestaurantAccessible,
} from "./tenancy";

export type PaymentInitiation =
  | {
      mode: "demo";
      provider: "DEMO";
      paymentId: string;
      amount: number;
      currency: string;
      upiString: string;
      qrDataUrl: string;
      expiresInSeconds: number;
    }
  | {
      mode: "live";
      provider: "RAZORPAY";
      paymentId: string;
      amount: number;
      currency: string;
      qrId: string;
      qrImageUrl: string;
      expiresInSeconds: number;
    };

export async function initiatePayment(input: {
  orderId: string;
  trackingToken?: string | null;
  staff?: OrderActor | null;
}): Promise<PaymentInitiation & { alreadyPaid?: boolean }> {
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    include: { restaurant: { include: { settings: true } } },
  });
  if (!order) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
  // Expired / suspended / deleted restaurants cannot take payments.
  const derived = deriveRestaurantStatus(order.restaurant);
  if (!isRestaurantAccessible(derived)) {
    throw new ApiError(
      403,
      inaccessibilityMessage(derived),
      `RESTAURANT_${derived}`,
    );
  }
  const allowed = await authorizeOrderAccess({
    order,
    trackingToken: input.trackingToken,
    staff: input.staff,
  });
  if (!allowed) {
    throw new ApiError(403, "This payment link is not valid for that order", "PAYMENT_DENIED");
  }
  if (order.status === "CANCELLED") {
    throw new ApiError(409, "A voided order cannot be paid", "ORDER_CANCELLED");
  }
  if (order.paymentStatus === "PAID") {
    throw new ApiError(409, "This order is already paid", "ALREADY_PAID");
  }

  const amount = Number(order.total);
  const currency = order.currency;
  const demo = process.env.PAYMENTS_DEMO_MODE === "true";
  const paymentId = randomUUID();
  const expiresInSeconds = 1800;

  if (demo) {
    const upiId = process.env.DEMO_UPI_ID ?? "demo@spiceroute";
    const upiString = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(order.restaurant.name)}&am=${amount.toFixed(2)}&cu=${currency}&tn=${encodeURIComponent(`Order ${order.orderNumber}`)}`;
    const qrDataUrl = await QRCode.toDataURL(upiString, {
      width: 360,
      margin: 1,
      color: { dark: "#173F35", light: "#FFFFFF" },
      errorCorrectionLevel: "M",
    });
    await db.payment.create({
      data: {
        id: paymentId,
        orderId: order.id,
        provider: "DEMO",
        amount: new D(amount),
        currency,
        status: "PENDING",
        upiString,
      },
    });
    return {
      mode: "demo",
      provider: "DEMO",
      paymentId,
      amount,
      currency,
      upiString,
      qrDataUrl,
      expiresInSeconds,
    };
  }

  if (!razorpayConfigured()) {
    throw new ApiError(
      503,
      "Online payments are not configured. Add Razorpay keys to the environment.",
      "PAYMENTS_NOT_CONFIGURED",
    );
  }

  const payment = await db.payment.create({
    data: {
      id: paymentId,
      orderId: order.id,
      provider: "RAZORPAY",
      amount: new D(amount),
      currency,
      status: "PENDING",
    },
  });
  try {
    const qr = await createRazorpayQr({
      amountPaise: Math.round(amount * 100),
      restaurantName: order.restaurant.name,
      description: `Order #${order.orderNumber}`,
      notes: {
        orderId: order.id,
        paymentId: payment.id,
        orderNumber: String(order.orderNumber),
      },
      expiresInSeconds,
    });
    await db.payment.update({
      where: { id: payment.id },
      data: {
        providerOrderId: qr.id,
        qrImageUrl: qr.image_url,
        rawPayload: {
          qrId: qr.id,
          status: qr.status,
          ...(qr.close_by ? { closeBy: qr.close_by } : {}),
        },
      },
    });
    return {
      mode: "live",
      provider: "RAZORPAY",
      paymentId: payment.id,
      amount,
      currency,
      qrId: qr.id,
      qrImageUrl: qr.image_url,
      expiresInSeconds,
    };
  } catch (error) {
    await db.payment
      .update({
        where: { id: payment.id },
        data: {
          status: "FAILED",
          rawPayload: {
            error: error instanceof Error ? error.message : "Razorpay QR creation failed",
          },
        },
      })
      .catch(() => undefined);
    throw new ApiError(
      502,
      "Razorpay could not create the payment QR. Please try again.",
      "PAYMENT_PROVIDER_ERROR",
    );
  }
}

/** Demo-only confirmation; never available unless PAYMENTS_DEMO_MODE=true. */
export async function confirmDemoPayment(input: {
  orderId: string;
  trackingToken: string;
}) {
  if (process.env.PAYMENTS_DEMO_MODE !== "true") {
    throw new ApiError(403, "Demo payments are disabled", "DEMO_DISABLED");
  }
  const order = await db.order.findUnique({ where: { id: input.orderId } });
  if (!order) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
  const allowed = await authorizeOrderAccess({ order, trackingToken: input.trackingToken });
  if (!allowed) {
    throw new ApiError(403, "This payment link is not valid for that order", "PAYMENT_DENIED");
  }
  if (order.paymentStatus !== "PAID") {
    const pending = await db.payment.findFirst({
      where: { orderId: order.id, provider: "DEMO", status: "PENDING" },
      orderBy: { createdAt: "desc" },
    });
    if (!pending) {
      throw new ApiError(409, "Start a payment before confirming it.", "NO_PENDING_PAYMENT");
    }
    return markOrderPaid({
      orderId: order.id,
      paymentId: pending.id,
      provider: "DEMO",
      providerPaymentId: `demo-${pending.id}`,
      method: "upi",
      actorType: "CUSTOMER",
    });
  }
  // Idempotent confirmation if the webhook/demo click is replayed.
  return markOrderPaid({
    orderId: order.id,
    provider: "DEMO",
    method: "upi",
    actorType: "CUSTOMER",
  });
}
