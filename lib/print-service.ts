import type { OrderDTO } from "./types";
import { buildEscPosReceipt, sendToPrinter } from "./printer";

export async function attemptThermalPrint(input: {
  order: OrderDTO;
  restaurant: { name: string; address: string; phone: string };
  settings: { printerIp: string | null; printerPort: number };
}): Promise<{ printed: boolean; error: string | null }> {
  if (!input.settings.printerIp) {
    return { printed: false, error: "No thermal printer is configured." };
  }
  try {
    const data = buildEscPosReceipt(input.order, input.restaurant);
    await sendToPrinter({
      ip: input.settings.printerIp,
      port: input.settings.printerPort,
      data,
      timeoutMs: 3000,
    });
    return { printed: true, error: null };
  } catch (error) {
    return {
      printed: false,
      error: error instanceof Error ? error.message : "Printer is unreachable.",
    };
  }
}

export function whatsappBillUrl(order: OrderDTO, restaurantName: string): string | null {
  if (!order.customerPhone) return null;
  const digits = order.customerPhone.replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits;
  const message = `Here is your bill from ${restaurantName} for order #${order.orderNumber}: ${new Intl.NumberFormat("en-IN", { style: "currency", currency: order.currency || "INR", maximumFractionDigits: order.total % 1 === 0 ? 0 : 2 }).format(order.total)}. Thank you!`;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
