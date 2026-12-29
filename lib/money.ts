import { Prisma } from "@prisma/client";

export const D = Prisma.Decimal;

export function dec(value: Prisma.Decimal | number | string): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) return value;
  return new Prisma.Decimal(value);
}

export function round2(value: Prisma.Decimal | number | string): Prisma.Decimal {
  return dec(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function num(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

/**
 * Single source of truth for order arithmetic. Tax is charged on the discounted
 * subtotal; delivery is a flat restaurant setting and is never hardcoded.
 */
export function calculateTotals(input: {
  subtotal: Prisma.Decimal | number | string;
  discountAmount?: Prisma.Decimal | number | string;
  taxRatePercent: Prisma.Decimal | number | string;
  deliveryCharge: Prisma.Decimal | number | string;
}) {
  const subtotal = round2(input.subtotal);
  let discountAmount = round2(input.discountAmount ?? 0);
  if (discountAmount.isNegative()) discountAmount = new D(0);
  if (discountAmount.greaterThan(subtotal)) discountAmount = subtotal;

  const taxable = subtotal.minus(discountAmount);
  const taxRatePercent = dec(input.taxRatePercent);
  const taxAmount = round2(taxable.mul(taxRatePercent).div(100));
  const deliveryCharge = round2(input.deliveryCharge);
  const total = round2(taxable.plus(taxAmount).plus(deliveryCharge));
  return { subtotal, discountAmount, taxAmount, deliveryCharge, total };
}

export function percentOfSubtotal(
  subtotal: Prisma.Decimal,
  discountAmount: Prisma.Decimal,
): Prisma.Decimal {
  if (subtotal.isZero()) return new D(0);
  return round2(discountAmount.mul(100).div(subtotal));
}
