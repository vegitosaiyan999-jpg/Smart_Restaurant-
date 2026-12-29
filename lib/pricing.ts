import { D, dec, round2 } from "./money";

/** Delivery charges come exclusively from restaurant settings. */
export function deliveryFeeFor(input: {
  orderType: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  subtotal: ReturnType<typeof dec>;
  deliveryCharge: ReturnType<typeof dec>;
  freeDeliveryThreshold?: ReturnType<typeof dec> | null;
}) {
  if (input.orderType !== "DELIVERY") return new D(0);
  const threshold = input.freeDeliveryThreshold;
  if (threshold && threshold.greaterThan(0) && input.subtotal.gte(threshold)) {
    return new D(0);
  }
  return round2(input.deliveryCharge);
}
