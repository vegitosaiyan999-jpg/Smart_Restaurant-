import { db } from "./db";
import { queueAutomation } from "./automation";
import { ORDER_INCLUDE } from "./order-include";
import { serializeOrder } from "./serializers";
import type { OrderDTO } from "./types";
import { formatINR, titleCase } from "./utils";

type TemplateName =
  | "order_confirmed"
  | "order_ready"
  | "receipt"
  | "order_placed"
  | null;

function suggestedMessage(
  order: OrderDTO,
): { template: TemplateName; message: string | null } {
  if (order.status === "PLACED") {
    const where = order.table ? ` for ${order.table.name}` : "";
    return {
      template: "order_confirmed",
      message: `Order #${order.orderNumber} received${where}. Ready in ~15 mins.`,
    };
  }
  if (order.status === "READY") {
    return {
      template: "order_ready",
      message:
        order.orderType === "DINE_IN"
          ? "Your order is ready! Waiter will serve shortly."
          : "Ready for pickup!",
    };
  }
  if (order.status === "PAID") {
    return {
      template: "receipt",
      message: `Here is your bill for ${formatINR(order.total)}. Thank you!`,
    };
  }
  return { template: null, message: null };
}

export function buildOrderAutomationPayload(input: {
  order: OrderDTO;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    whatsappNumber: string | null;
  };
  previousStatus: string | null;
  paymentReceived?: boolean;
}): Record<string, unknown> {
  const { order, restaurant } = input;
  // A payment on an order that hasn't reached READY yet is still a receipt event.
  const suggested = input.paymentReceived
    ? {
        template: "receipt" as const,
        message: `Here is your bill for ${formatINR(order.total)}. Thank you!`,
      }
    : suggestedMessage(order);
  const whatsappRecipient = order.customerPhone
    ? order.customerPhone.length === 10
      ? `91${order.customerPhone}`
      : order.customerPhone
    : null;
  return {
    event: "order.status_changed",
    version: 1,
    eventId: `${order.id}:${order.status}:${order.paymentStatus}:${order.updatedAt}`,
    occurredAt: new Date().toISOString(),
    previousStatus: input.previousStatus,
    status: order.status,
    statusLabel: titleCase(order.status),
    paymentReceived: Boolean(input.paymentReceived),
    paymentStatus: order.paymentStatus,
    paid: order.paymentStatus === "PAID",
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      ownerWhatsapp: restaurant.whatsappNumber,
    },
    order: {
      id: order.id,
      number: `#${order.orderNumber}`,
      orderNumber: order.orderNumber,
      type: order.orderType,
      table: order.table?.name ?? null,
      tableId: order.tableId,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      deliveryAddress: order.deliveryAddress,
      notes: order.notes,
      placedAt: order.placedAt,
      preparingAt: order.preparingAt,
      readyAt: order.readyAt,
      servedAt: order.servedAt,
      paidAt: order.paidAt,
      cancelledAt: order.cancelledAt,
      paymentMethod: order.paymentMethod,
    },
    items: order.items.map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      price: item.price,
      lineTotal: item.lineTotal,
      notes: item.notes,
    })),
    totals: {
      subtotal: order.subtotal,
      discount: order.discountAmount,
      taxRatePercent: order.taxRatePercent,
      tax: order.taxAmount,
      delivery: order.deliveryCharge,
      total: order.total,
      currency: order.currency,
    },
    // n8n can pass this through directly to Meta Cloud API. PREPARING/SERVED
    // intentionally send no customer message — they only update the sheets.
    template: suggested.template,
    message: suggested.message,
    whatsapp: {
      recipient: whatsappRecipient,
      template: suggested.template,
      message: suggested.message,
    },
    sheets: {
      liveOrdersKey: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      total: order.total,
    },
  };
}

/** Called after commit by order creation, status changes, payments and voids. */
export async function triggerOrderAutomation(
  orderId: string,
  previousStatus: string | null,
  options?: { paymentReceived?: boolean },
) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: ORDER_INCLUDE,
  });
  if (!order) return null;
  const restaurant = await db.restaurant.findUnique({
    where: { id: order.restaurantId },
    include: { settings: { select: { whatsappNumber: true } } },
  });
  if (!restaurant) return null;
  const payload = buildOrderAutomationPayload({
    order: serializeOrder(order),
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      whatsappNumber: restaurant.settings?.whatsappNumber ?? null,
    },
    previousStatus,
    paymentReceived: options?.paymentReceived,
  });
  return queueAutomation({
    restaurantId: restaurant.id,
    event: "order.status_changed",
    payload,
  });
}
