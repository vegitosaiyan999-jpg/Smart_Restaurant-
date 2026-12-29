export const SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL?.replace(/\/$/, "") ?? "http://localhost:3001";

export const STAFF_SOCKET_EVENTS = [
  "order:created",
  "order:status",
  "order:paid",
  "order:updated",
  "tables:changed",
  "service:request",
  "service:resolved",
  "approval:request",
  "approval:decided",
  "shift:started",
  "review:private",
] as const;

export const IS_DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export const ORDER_TYPE_LABELS: Record<string, string> = {
  DINE_IN: "Dine-in",
  TAKEAWAY: "Takeaway",
  DELIVERY: "Delivery",
};

export const STATUS_LABELS: Record<string, string> = {
  PLACED: "New order",
  PREPARING: "In the kitchen",
  READY: "Ready",
  SERVED: "Served",
  PAID: "Paid",
  CANCELLED: "Voided",
};
