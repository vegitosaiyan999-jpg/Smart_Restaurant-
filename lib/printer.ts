import { createConnection } from "node:net";
import type { OrderDTO } from "./types";
import { formatINR } from "./utils";

const ESC = 0x1b;
const GS = 0x1d;

function ascii(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7e]/g, "");
}

function line(left: string, right: string, width = 42): string {
  const l = ascii(left);
  const r = ascii(right);
  const gap = Math.max(1, width - l.length - r.length);
  return `${l}${" ".repeat(gap)}${r}`;
}

/**
 * Builds a compact 80mm ESC/POS receipt. Currency is printed as "Rs." because
 * many thermal printers don't have a glyph for the rupee sign in their code page.
 */
export function buildEscPosReceipt(
  order: OrderDTO,
  restaurant: { name: string; address: string; phone: string },
): Buffer {
  const chunks: Buffer[] = [];
  const push = (data: string | number[]) => {
    chunks.push(typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data));
  };
  const text = (value: string) => push(`${ascii(value)}\n`);

  push([ESC, 0x40]); // initialize
  push([ESC, 0x61, 0x01]); // center
  push([GS, 0x21, 0x11]); // double width + height
  push([ESC, 0x45, 0x01]); // bold
  text(restaurant.name);
  push([GS, 0x21, 0x00]);
  push([ESC, 0x45, 0x00]);
  text(restaurant.address);
  text(`Tel: ${restaurant.phone}`);
  text("------------------------------------------");

  push([ESC, 0x61, 0x00]); // left
  push([ESC, 0x45, 0x01]);
  text(`ORDER #${order.orderNumber}`);
  push([ESC, 0x45, 0x00]);
  text(
    `${order.orderType.replace("_", "-")}${order.table ? `  |  ${order.table.name}` : ""}`,
  );
  if (order.customerName) text(`Guest: ${order.customerName}`);
  text("------------------------------------------");
  for (const item of order.items) {
    text(`${item.quantity} x ${item.name}`);
    text(line("", formatINR(item.lineTotal), 42));
  }
  text("------------------------------------------");
  text(line("Subtotal", formatINR(order.subtotal)));
  if (order.discountAmount > 0) {
    text(line("Discount", `-${formatINR(order.discountAmount)}`));
  }
  text(line(`Tax (${order.taxRatePercent}%)`, formatINR(order.taxAmount)));
  if (order.deliveryCharge > 0) text(line("Delivery", formatINR(order.deliveryCharge)));
  push([ESC, 0x45, 0x01]);
  push([GS, 0x21, 0x01]);
  text(line("TOTAL", formatINR(order.total)));
  push([GS, 0x21, 0x00]);
  push([ESC, 0x45, 0x00]);
  text(
    order.paymentStatus === "PAID"
      ? `PAID${order.paymentMethod ? ` - ${order.paymentMethod}` : ""}`
      : "PAYMENT DUE",
  );
  if (order.notes) text(`Note: ${order.notes}`);
  text("------------------------------------------");
  push([ESC, 0x61, 0x01]);
  text("Thank you for dining with us!");
  text("");
  text("");
  push([GS, 0x56, 0x00]); // full cut
  return Buffer.concat(chunks);
}

/** Sends raw bytes to an ESC/POS network printer (usually port 9100). */
export async function sendToPrinter(input: {
  ip: string;
  port: number;
  data: Buffer;
  timeoutMs?: number;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: input.ip, port: input.port });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(
      () => finish(new Error(`Printer at ${input.ip}:${input.port} timed out`)),
      input.timeoutMs ?? 3000,
    );
    socket.once("connect", () => {
      socket.write(input.data, (error) => {
        if (error) finish(error);
        else {
          socket.end();
          finish();
        }
      });
    });
    socket.once("error", (error) => finish(error));
  });
}
