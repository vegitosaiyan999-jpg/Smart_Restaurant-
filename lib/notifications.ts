import { db } from "./db";
import { queueAutomation } from "./automation";

/**
 * Low-stock alerts are throttled to at most once every 6 hours per item so a
 * busy service doesn't send the owner dozens of duplicate WhatsApp messages.
 */
export async function triggerLowStockAlert(itemId: string): Promise<boolean> {
  const item = await db.menuItem.findUnique({
    where: { id: itemId },
    include: { restaurant: { include: { settings: true } } },
  });
  if (!item) return false;
  const threshold = item.lowStockThreshold ?? item.restaurant.settings?.lowStockThreshold ?? 5;
  if (item.stockCount > threshold) return false;
  const last = item.lastLowStockAlertAt?.getTime() ?? 0;
  if (Date.now() - last < 6 * 60 * 60 * 1000) return false;

  await db.menuItem.update({
    where: { id: item.id },
    data: { lastLowStockAlertAt: new Date() },
  });
  await queueAutomation({
    restaurantId: item.restaurantId,
    event: "stock.low",
    payload: {
      event: "stock.low",
      template: "low_stock_alert",
      message: `⚠️ ${item.name} is down to ${item.stockCount} ${item.stockCount === 1 ? "unit" : "units"}.`,
      restaurant: {
        id: item.restaurant.id,
        name: item.restaurant.name,
        slug: item.restaurant.slug,
      },
      item: {
        id: item.id,
        name: item.name,
        stockCount: item.stockCount,
        threshold,
      },
      recipient: {
        whatsapp: item.restaurant.settings?.whatsappNumber ?? null,
      },
      occurredAt: new Date().toISOString(),
    },
  });
  return true;
}

/** Sends low-rating reviews privately to the owner and never posts them publicly. */
export async function triggerPrivateReviewAlert(reviewId: string): Promise<boolean> {
  const review = await db.review.findUnique({
    where: { id: reviewId },
    include: {
      order: { select: { orderNumber: true, customerName: true } },
      table: { select: { name: true } },
      restaurant: { include: { settings: true } },
    },
  });
  if (!review || !review.isPrivate) return false;
  const tableLabel = review.table?.name ?? (review.customerName ? `Guest ${review.customerName}` : "A guest");
  const reason = review.comment?.trim() || "No reason was left.";
  await queueAutomation({
    restaurantId: review.restaurantId,
    event: "review.private",
    payload: {
      event: "review.private",
      template: "private_review_alert",
      message: `🚨 ${tableLabel} gave ${review.rating} stars. Reason: ${reason}`,
      restaurant: {
        id: review.restaurant.id,
        name: review.restaurant.name,
        slug: review.restaurant.slug,
      },
      review: {
        id: review.id,
        orderId: review.orderId,
        orderNumber: review.order.orderNumber,
        rating: review.rating,
        comment: review.comment,
        table: review.table?.name ?? null,
        customerName: review.customerName,
      },
      recipient: { whatsapp: review.restaurant.settings?.whatsappNumber ?? null },
      occurredAt: new Date().toISOString(),
    },
  });
  return true;
}
