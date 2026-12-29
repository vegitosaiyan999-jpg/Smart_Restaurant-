import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { OrderDTO } from "./types";
import { formatDateTime, formatINR } from "./utils";

function wrap(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

/**
 * A clean A4 PDF bill used as the printer fallback and for customer downloads.
 * Built-in PDF fonts don't include the rupee glyph, so amounts use "Rs.".
 */
export async function buildReceiptPdf(
  order: OrderDTO,
  restaurant: { name: string; address: string; phone: string; email: string | null },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.09, 0.16, 0.13);
  const muted = rgb(0.38, 0.44, 0.4);
  const accent = rgb(0.94, 0.38, 0.2);
  const rule = rgb(0.86, 0.83, 0.77);
  const margin = 54;
  const width = page.getWidth() - margin * 2;
  let y = page.getHeight() - 58;

  page.drawRectangle({ x: margin, y: y - 8, width: 8, height: 26, color: accent });
  page.drawText(restaurant.name, { x: margin + 20, y, size: 22, font: bold, color: ink });
  y -= 24;
  page.drawText(restaurant.address, { x: margin + 20, y, size: 9.5, font: regular, color: muted });
  y -= 14;
  page.drawText(
    `${restaurant.phone}${restaurant.email ? `  |  ${restaurant.email}` : ""}`,
    { x: margin + 20, y, size: 9.5, font: regular, color: muted },
  );
  y -= 34;
  page.drawText("BILL / RECEIPT", { x: margin, y, size: 11, font: bold, color: accent });
  y -= 22;
  page.drawText(`Order #${order.orderNumber}`, { x: margin, y, size: 18, font: bold, color: ink });
  page.drawText(formatDateTime(order.placedAt), {
    x: page.getWidth() - margin - regular.widthOfTextAtSize(formatDateTime(order.placedAt), 9.5),
    y: y + 2,
    size: 9.5,
    font: regular,
    color: muted,
  });
  y -= 20;
  const meta = [
    order.orderType === "DINE_IN"
      ? `Dine-in${order.table ? `  |  ${order.table.name}` : ""}`
      : order.orderType === "DELIVERY"
        ? "Delivery"
        : "Takeaway",
    order.customerName ? `Guest: ${order.customerName}` : null,
    order.customerPhone ? `Phone: ${order.customerPhone}` : null,
  ].filter(Boolean) as string[];
  page.drawText(meta.join("   |   "), { x: margin, y, size: 10, font: regular, color: muted });
  y -= 18;
  if (order.deliveryAddress) {
    const lines = wrap(order.deliveryAddress, regular, 9.5, width);
    for (const l of lines) {
      page.drawText(l, { x: margin, y, size: 9.5, font: regular, color: muted });
      y -= 13;
    }
  }
  y -= 8;
  page.drawLine({ start: { x: margin, y }, end: { x: margin + width, y }, thickness: 1, color: rule });
  y -= 22;

  // Column headings
  page.drawText("ITEM", { x: margin, y, size: 8.5, font: bold, color: muted });
  page.drawText("QTY", { x: margin + width - 170, y, size: 8.5, font: bold, color: muted });
  page.drawText("RATE", { x: margin + width - 122, y, size: 8.5, font: bold, color: muted });
  page.drawText("AMOUNT", {
    x: margin + width - bold.widthOfTextAtSize("AMOUNT", 8.5),
    y,
    size: 8.5,
    font: bold,
    color: muted,
  });
  y -= 18;
  for (const item of order.items) {
    const nameLines = wrap(item.name, regular, 10.5, width - 185);
    page.drawText(nameLines[0]!, { x: margin, y, size: 10.5, font: regular, color: ink });
    page.drawText(String(item.quantity), { x: margin + width - 170, y, size: 10, font: regular, color: ink });
    page.drawText(formatINR(item.price, false), { x: margin + width - 122, y, size: 10, font: regular, color: ink });
    page.drawText(formatINR(item.lineTotal, false), {
      x: margin + width - regular.widthOfTextAtSize(formatINR(item.lineTotal, false), 10),
      y,
      size: 10,
      font: regular,
      color: ink,
    });
    y -= 17;
    for (const extra of nameLines.slice(1)) {
      page.drawText(extra, { x: margin, y, size: 9.5, font: regular, color: muted });
      y -= 14;
    }
  }
  y -= 8;
  page.drawLine({ start: { x: margin, y }, end: { x: margin + width, y }, thickness: 1, color: rule });
  y -= 24;

  const totalX = margin + width;
  const labelX = totalX - 230;
  const summary: Array<[string, string]> = [
    ["Subtotal", formatINR(order.subtotal)],
    ...(order.discountAmount > 0
      ? [[`Discount`, `-${formatINR(order.discountAmount)}`] as [string, string]]
      : []),
    [`Tax (${order.taxRatePercent}%)`, formatINR(order.taxAmount)],
    ...(order.deliveryCharge > 0
      ? [["Delivery", formatINR(order.deliveryCharge)] as [string, string]]
      : []),
  ];
  for (const [label, value] of summary) {
    page.drawText(label, { x: labelX, y, size: 10, font: regular, color: muted });
    page.drawText(value, {
      x: totalX - regular.widthOfTextAtSize(value, 10),
      y,
      size: 10,
      font: regular,
      color: ink,
    });
    y -= 19;
  }
  page.drawLine({ start: { x: labelX, y: y + 5 }, end: { x: totalX, y: y + 5 }, thickness: 1, color: rule });
  y -= 16;
  page.drawText("TOTAL", { x: labelX, y, size: 13, font: bold, color: ink });
  page.drawText(formatINR(order.total), {
    x: totalX - bold.widthOfTextAtSize(formatINR(order.total), 15),
    y: y - 2,
    size: 15,
    font: bold,
    color: ink,
  });
  y -= 28;

  const paid = order.paymentStatus === "PAID";
  page.drawText(paid ? "PAID" : "PAYMENT DUE", { x: margin, y, size: 10, font: bold, color: paid ? rgb(0.18, 0.45, 0.32) : accent });
  page.drawText(
    paid
      ? `${order.paymentMethod ? order.paymentMethod.toUpperCase() : "PAID"}  |  ${formatDateTime(order.paidAt)}`
      : "Please pay at the counter or scan the UPI QR shown on the order page.",
    { x: margin + 90, y, size: 9.5, font: regular, color: muted },
  );
  y -= 26;
  if (order.notes) {
    page.drawText("Kitchen note", { x: margin, y, size: 9, font: bold, color: muted });
    y -= 14;
    for (const l of wrap(order.notes, regular, 10, width)) {
      page.drawText(l, { x: margin, y, size: 10, font: regular, color: ink });
      y -= 14;
    }
    y -= 10;
  }
  page.drawText("Thank you for dining with us.", { x: margin, y: Math.max(y - 14, 40), size: 10, font: regular, color: muted });
  return pdf.save();
}
