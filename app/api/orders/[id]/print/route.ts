import { NextRequest, NextResponse } from "next/server";
import { ApiError, handleRouteError, requireStaff } from "@/lib/api";
import { db } from "@/lib/db";
import { ORDER_INCLUDE } from "@/lib/order-include";
import { attemptThermalPrint, whatsappBillUrl } from "@/lib/print-service";
import { serializeOrder } from "@/lib/serializers";

export const runtime = "nodejs";

/**
 * Attempts a raw ESC/POS print. If the printer at the configured IP is
 * unreachable, the response still succeeds with fallback: true and gives the
 * caller a PDF receipt URL plus a WhatsApp bill link. Re-Print uses this same
 * endpoint, and every attempt is recorded.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await requireStaff(request, ["OWNER", "MANAGER", "CASHIER"]);
    const { id } = await context.params;
    const order = await db.order.findFirst({
      where: { id, restaurantId: staff.restaurantId },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
    const restaurant = await db.restaurant.findUniqueOrThrow({
      where: { id: staff.restaurantId },
      include: { settings: true },
    });
    const dto = serializeOrder(order);
    const result = await attemptThermalPrint({
      order: dto,
      restaurant: { name: restaurant.name, address: restaurant.address, phone: restaurant.phone },
      settings: {
        printerIp: restaurant.settings?.printerIp ?? null,
        printerPort: restaurant.settings?.printerPort ?? 9100,
      },
    });
    await db.printJob.create({
      data: {
        orderId: id,
        staffId: staff.id,
        status: result.printed ? "PRINTED" : "FALLBACK",
        error: result.error,
      },
    });
    return NextResponse.json({
      printed: result.printed,
      fallback: !result.printed,
      message: result.printed
        ? "Receipt sent to the thermal printer."
        : `Print failed: ${result.error} Use the PDF or WhatsApp fallback below.`,
      pdfUrl: `/api/orders/${id}/receipt`,
      whatsappUrl: whatsappBillUrl(dto, restaurant.name),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
