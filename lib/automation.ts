import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "./db";

export type AutomationEvent =
  | "order.status_changed"
  | "stock.low"
  | "review.private";

const EVENT_CONFIG: Record<
  AutomationEvent,
  { path: string; overrideEnv: string }
> = {
  "order.status_changed": {
    path: "/webhooks/order-status-change",
    overrideEnv: "N8N_ORDER_WEBHOOK_URL",
  },
  "stock.low": {
    path: "/webhooks/low-stock-alert",
    overrideEnv: "N8N_LOW_STOCK_WEBHOOK_URL",
  },
  "review.private": {
    path: "/webhooks/private-review",
    overrideEnv: "N8N_PRIVATE_REVIEW_WEBHOOK_URL",
  },
};

export function automationTargetFor(event: AutomationEvent): string | null {
  const config = EVENT_CONFIG[event];
  const override = process.env[config.overrideEnv]?.trim();
  if (override) return override;
  const base = process.env.N8N_WEBHOOK_BASE_URL?.trim().replace(/\/$/, "");
  if (!base) return null;
  return `${base}${config.path}`;
}

/**
 * Writes an outbox row and delivers it after the response has been sent.
 * If n8n is slow or down, the order request never blocks and the cron route
 * retries a failed delivery exactly once, one minute later.
 */
export async function queueAutomation(input: {
  restaurantId: string | null;
  event: AutomationEvent;
  payload: Record<string, unknown>;
}) {
  const targetUrl = automationTargetFor(input.event);
  const delivery = await db.automationDelivery.create({
    data: {
      restaurantId: input.restaurantId,
      event: input.event,
      payload: input.payload as Prisma.InputJsonValue,
      targetUrl,
      status: targetUrl ? "PENDING" : "SKIPPED",
      lastError: targetUrl ? null : "Webhook URL not configured",
      nextRetryAt: targetUrl ? new Date(Date.now() + 60_000) : null,
    },
  });

  if (targetUrl) {
    try {
      after(() => dispatchAutomation(delivery.id));
    } catch {
      // Outside a Next request context (for example in scripts), deliver inline.
      void dispatchAutomation(delivery.id);
    }
  }
  return delivery.id;
}

export async function dispatchAutomation(deliveryId: string): Promise<boolean> {
  const delivery = await db.automationDelivery.findUnique({
    where: { id: deliveryId },
  });
  if (!delivery || !delivery.targetUrl || delivery.status === "DELIVERED") {
    return delivery?.status === "DELIVERED";
  }

  const attempt = delivery.attempts + 1;
  try {
    const response = await fetch(delivery.targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "SmartRestaurantOS-Automation/1.0",
        "x-sro-event": delivery.event,
        "x-sro-delivery": delivery.id,
      },
      body: JSON.stringify(delivery.payload),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      throw new Error(`Webhook responded with HTTP ${response.status}`);
    }
    await db.automationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "DELIVERED",
        attempts: attempt,
        lastStatusCode: response.status,
        lastError: null,
        deliveredAt: new Date(),
        nextRetryAt: null,
      },
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown delivery error";
    const exhausted = attempt >= 2;
    await db.automationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: exhausted ? "FAILED" : "PENDING",
        attempts: attempt,
        lastError: message,
        nextRetryAt: exhausted ? null : new Date(Date.now() + 60_000),
      },
    });
    return false;
  }
}

/** Called by the cron route: retries due outbox rows. Each row gets one retry. */
export async function retryDueAutomations(limit = 20) {
  const due = await db.automationDelivery.findMany({
    where: { status: "PENDING", nextRetryAt: { lte: new Date() }, targetUrl: { not: null } },
    orderBy: { nextRetryAt: "asc" },
    take: limit,
  });
  let delivered = 0;
  for (const delivery of due) {
    if (await dispatchAutomation(delivery.id)) delivered++;
  }
  return { attempted: due.length, delivered };
}
