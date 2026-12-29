import { Prisma } from "@prisma/client";
import { ApiError } from "./api";
import { db } from "./db";
import { signTrackToken, verifyToken, type VerifyTokenPayload } from "./jwt";
import { D, calculateTotals, dec, round2 } from "./money";
import { ORDER_INCLUDE, type FullOrder } from "./order-include";
import { triggerOrderAutomation } from "./order-automation";
import { deliveryFeeFor } from "./pricing";
import { emitRealtime, REALTIME } from "./realtime";
import { serializeOrder, serializeOrderForGuest } from "./serializers";
import { syncTableStatus } from "./tables";
import { triggerLowStockAlert } from "./notifications";
import {
  deriveRestaurantStatus,
  inaccessibilityMessage,
  isRestaurantAccessible,
} from "./tenancy";

export type OrderTypeValue = "DINE_IN" | "TAKEAWAY" | "DELIVERY";
type TransitionTarget = "PREPARING" | "READY" | "SERVED";

export type OrderActor = {
  id: string;
  role: string;
  restaurantId: string;
};

export function normalizePhone(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  return /^\d{10,15}$/.test(digits) ? digits : null;
}

export async function fetchFullOrder(orderId: string): Promise<FullOrder | null> {
  return db.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
}

function transitionAllowed(role: string, target: TransitionTarget): boolean {
  if (target === "PREPARING" || target === "READY") {
    return ["KITCHEN", "MANAGER", "OWNER"].includes(role);
  }
  return ["CASHIER", "MANAGER", "OWNER"].includes(role);
}

/**
 * Idempotent KDS/billing transition. KITCHEN can move PLACED→PREPARING→READY;
 * front-of-house can mark READY/PAID→SERVED. If a transition is already at or
 * beyond the requested step (for example a queued offline action finally
 * arrives after another tablet completed it), it succeeds without a new row.
 */
export async function transitionOrderStatus(input: {
  orderId: string;
  staff: OrderActor;
  to: TransitionTarget;
  clientActionId?: string | null;
  note?: string | null;
}): Promise<{
  order: ReturnType<typeof serializeOrder>;
  changed: boolean;
  alreadyApplied: boolean;
}> {
  const { orderId, staff, to } = input;
  if (!transitionAllowed(staff.role, to)) {
    throw new ApiError(403, "Your role cannot make this order update", "FORBIDDEN");
  }

  if (input.clientActionId) {
    const existingEvent = await db.orderStatusHistory.findUnique({
      where: { clientActionId: input.clientActionId },
    });
    if (existingEvent) {
      if (existingEvent.orderId !== orderId) {
        throw new ApiError(409, "That offline action ID was already used", "ACTION_ID_CONFLICT");
      }
      const existing = await fetchFullOrder(orderId);
      if (!existing) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
      return { order: serializeOrder(existing), changed: false, alreadyApplied: true };
    }
  }

  try {
    const result = await db.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || order.restaurantId !== staff.restaurantId) {
        throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
      }
      if (order.status === "CANCELLED") {
        throw new ApiError(409, "This order has been voided", "ORDER_CANCELLED");
      }

      let nextStatus: FullOrder["status"] | null = null;
      if (to === "PREPARING") {
        if (order.status === "PLACED") nextStatus = "PREPARING";
        else if (["PREPARING", "READY", "SERVED", "PAID"].includes(order.status)) {
          return { changed: false, previousStatus: order.status };
        } else {
          throw new ApiError(409, "This order can no longer be moved to preparing", "INVALID_TRANSITION");
        }
      } else if (to === "READY") {
        if (order.status === "PLACED" || order.status === "PREPARING") {
          nextStatus = order.paymentStatus === "PAID" ? "PAID" : "READY";
        } else if (["READY", "SERVED", "PAID"].includes(order.status)) {
          return { changed: false, previousStatus: order.status };
        } else {
          throw new ApiError(409, "This order can no longer be marked ready", "INVALID_TRANSITION");
        }
      } else {
        if (order.status === "READY" || order.status === "PAID") nextStatus = "SERVED";
        else if (order.status === "SERVED") return { changed: false, previousStatus: order.status };
        else {
          throw new ApiError(
            409,
            "Only a ready or paid order can be marked served",
            "INVALID_TRANSITION",
          );
        }
      }

      const now = new Date();
      const updated = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: {
          status: nextStatus,
          ...(nextStatus === "PREPARING" ? { preparingAt: now } : {}),
          ...(to === "READY" ? { readyAt: now } : {}),
          ...(nextStatus === "SERVED" ? { servedAt: now } : {}),
        },
      });
      if (updated.count !== 1) {
        throw new ApiError(
          409,
          "Another device just updated this order. Refresh and try again.",
          "STALE_ORDER",
        );
      }
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: nextStatus,
          actorType: "STAFF",
          actorId: staff.id,
          note: input.note?.trim() || null,
          clientActionId: input.clientActionId || null,
        },
      });
      await syncTableStatus(tx, order.tableId);
      return { changed: true, previousStatus: order.status };
    });

    const full = await fetchFullOrder(orderId);
    if (!full) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
    const serialized = serializeOrder(full);
    if (result.changed) {
      void emitRealtime(
        [
          REALTIME.staff(full.restaurantId),
          REALTIME.kds(full.restaurantId),
          REALTIME.order(full.restaurantId, orderId),
          REALTIME.track(full.restaurantId, orderId),
        ],
        "order:status",
        { orderId, order: serializeOrderForGuest(full) },
      );
      void emitRealtime(REALTIME.staff(full.restaurantId), "tables:changed", {});
      await triggerOrderAutomation(orderId, result.previousStatus);
    }
    return {
      order: serialized,
      changed: result.changed,
      alreadyApplied: !result.changed,
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002" &&
      input.clientActionId
    ) {
      const existingEvent = await db.orderStatusHistory.findUnique({
        where: { clientActionId: input.clientActionId },
      });
      if (existingEvent?.orderId === orderId) {
        const existing = await fetchFullOrder(orderId);
        if (existing) {
          return { order: serializeOrder(existing), changed: false, alreadyApplied: true };
        }
      }
    }
    throw error;
  }
}

export type CreateOrderInput = {
  slug: string;
  orderType: OrderTypeValue;
  tableId?: string | null;
  verificationToken?: string | null;
  phone?: string | null;
  customerName?: string | null;
  address?: string | null;
  notes?: string | null;
  items: Array<{ menuItemId: string; quantity: number }>;
  idempotencyKey?: string | null;
};

/**
 * Places an order. The client only supplies menu item IDs and quantities:
 * every price, tax, delivery fee and total is recomputed from the database.
 */
export async function createOrder(input: CreateOrderInput): Promise<{
  order: ReturnType<typeof serializeOrder>;
  trackingToken: string;
  idempotent: boolean;
}> {
  const restaurant = await db.restaurant.findUnique({
    where: { slug: input.slug },
    include: { settings: true },
  });
  if (!restaurant || !restaurant.isActive) {
    throw new ApiError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");
  }
  // Contract/status gate: expired, suspended or deleted restaurants cannot take orders.
  const derived = deriveRestaurantStatus(restaurant);
  if (!isRestaurantAccessible(derived)) {
    throw new ApiError(
      403,
      inaccessibilityMessage(derived),
      `RESTAURANT_${derived}`,
    );
  }
  const settings = restaurant.settings;
  if (!settings) {
    throw new ApiError(409, "This restaurant has not finished setup yet.", "NOT_CONFIGURED");
  }
  if (!settings.acceptOrders) {
    throw new ApiError(409, "This restaurant is not accepting orders right now.", "ORDERS_PAUSED");
  }

  // Safe retry: a duplicate submit returns the original order, never a second charge/order.
  if (input.idempotencyKey) {
    const existing = await db.order.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: ORDER_INCLUDE,
    });
    if (existing) {
      if (existing.restaurantId !== restaurant.id) {
        throw new ApiError(409, "That order key is already in use", "IDEMPOTENCY_CONFLICT");
      }
      return {
        order: serializeOrder(existing),
        trackingToken: await signTrackToken(existing.id),
        idempotent: true,
      };
    }
  }

  const allowedTypes: OrderTypeValue[] = ["DINE_IN", "TAKEAWAY", "DELIVERY"];
  if (!allowedTypes.includes(input.orderType)) {
    throw new ApiError(422, "Choose a valid order type", "INVALID_ORDER_TYPE");
  }

  // Merge duplicate line IDs before checking stock so two lines can't oversell one item.
  const merged = new Map<string, number>();
  for (const line of input.items) {
    if (!line.menuItemId || !Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new ApiError(422, "Each cart line needs a valid quantity", "INVALID_QUANTITY");
    }
    merged.set(line.menuItemId, (merged.get(line.menuItemId) ?? 0) + line.quantity);
  }
  if (merged.size === 0) throw new ApiError(422, "Your cart is empty", "EMPTY_CART");
  if (merged.size > 50) throw new ApiError(422, "Too many different items in one order", "TOO_MANY_ITEMS");
  for (const quantity of merged.values()) {
    if (quantity > 99) throw new ApiError(422, "Maximum quantity per item is 99", "INVALID_QUANTITY");
  }

  let table: { id: string; pinVersion: number } | null = null;
  let verificationMethod = "BYPASS";

  if (input.orderType === "DINE_IN") {
    if (!input.tableId) {
      throw new ApiError(422, "Choose your table for dine-in", "TABLE_REQUIRED");
    }
    const dbTable = await db.diningTable.findFirst({
      where: { id: input.tableId, restaurantId: restaurant.id },
      select: { id: true, pinVersion: true },
    });
    if (!dbTable) {
      throw new ApiError(422, "That table does not belong to this restaurant", "BAD_TABLE");
    }
    const verified = await verifyToken<VerifyTokenPayload>(input.verificationToken);
    if (!verified || verified.type !== "verify" || verified.rid !== restaurant.id) {
      throw new ApiError(
        403,
        "Verify your table with location or PIN before ordering.",
        "VERIFICATION_REQUIRED",
      );
    }
    if (verified.scope === "pin") {
      if (verified.tid !== dbTable.id || verified.ver !== dbTable.pinVersion) {
        throw new ApiError(
          403,
          "This table PIN is no longer valid. Please verify again.",
          "VERIFICATION_EXPIRED",
        );
      }
      verificationMethod = "PIN";
    } else if (verified.scope === "location") {
      verificationMethod = "LOCATION";
    } else {
      throw new ApiError(403, "Verify your table to continue.", "VERIFICATION_REQUIRED");
    }
    table = { id: dbTable.id, pinVersion: dbTable.pinVersion };
  } else {
    const phone = normalizePhone(input.phone);
    if (!phone) {
      throw new ApiError(
        422,
        "A valid mobile number (10–15 digits) is required for takeaway and delivery.",
        "PHONE_REQUIRED",
      );
    }
    if (input.orderType === "DELIVERY" && (input.address ?? "").trim().length < 8) {
      throw new ApiError(422, "Add a delivery address", "ADDRESS_REQUIRED");
    }
  }
  const normalizedPhone = input.phone?.trim() ? normalizePhone(input.phone) : null;
  if (input.phone?.trim() && !normalizedPhone) {
    throw new ApiError(422, "Enter a valid mobile number (10–15 digits)", "INVALID_PHONE");
  }

  const menuItems = await db.menuItem.findMany({
    where: { id: { in: [...merged.keys()] }, restaurantId: restaurant.id },
    select: {
      id: true,
      name: true,
      price: true,
      stockCount: true,
      isAvailable: true,
      category: { select: { isActive: true } },
    },
  });
  const byId = new Map(menuItems.map((item) => [item.id, item]));
  const unavailable: Array<{ id: string; name?: string; available: number; requested: number }> = [];
  const lines: Array<{ menuItemId: string; name: string; price: Prisma.Decimal; quantity: number; lineTotal: Prisma.Decimal }> = [];
  for (const [menuItemId, quantity] of merged) {
    const item = byId.get(menuItemId);
    if (!item || !item.isAvailable || !item.category.isActive || item.stockCount < quantity) {
      unavailable.push({
        id: menuItemId,
        name: item?.name,
        available: item && item.isAvailable && item.category.isActive ? item.stockCount : 0,
        requested: quantity,
      });
      continue;
    }
    lines.push({
      menuItemId,
      name: item.name,
      price: item.price,
      quantity,
      lineTotal: round2(item.price.mul(quantity)),
    });
  }
  if (unavailable.length > 0) {
    throw new ApiError(
      409,
      `${unavailable[0]!.name ?? "An item"} is no longer available in that quantity. Refresh your cart.`,
      "ITEM_UNAVAILABLE",
      { items: unavailable },
    );
  }

  const subtotal = lines.reduce((sum, line) => sum.plus(line.lineTotal), new D(0));
  const deliveryCharge = deliveryFeeFor({
    orderType: input.orderType,
    subtotal,
    deliveryCharge: settings.deliveryCharge,
    freeDeliveryThreshold: settings.freeDeliveryThreshold,
  });
  const totals = calculateTotals({
    subtotal,
    taxRatePercent: settings.taxRatePercent,
    deliveryCharge,
  });

  let created: FullOrder;
  try {
    created = await db.$transaction(async (tx) => {
      const sequence = await tx.restaurant.update({
        where: { id: restaurant.id },
        data: { orderSequence: { increment: 1 } },
        select: { orderSequence: true },
      });

      // Atomic conditional decrement is the real oversell guard: two simultaneous
      // checkouts cannot both pass when only one portion remains.
      for (const line of lines) {
        const stockUpdate = await tx.menuItem.updateMany({
          where: {
            id: line.menuItemId,
            restaurantId: restaurant.id,
            isAvailable: true,
            stockCount: { gte: line.quantity },
          },
          data: { stockCount: { decrement: line.quantity } },
        });
        if (stockUpdate.count !== 1) {
          throw new ApiError(
            409,
            `${line.name} just sold out. Refresh your cart and try again.`,
            "ITEM_UNAVAILABLE",
            { items: [{ id: line.menuItemId, name: line.name, requested: line.quantity }] },
          );
        }
      }

      const order = await tx.order.create({
        data: {
          restaurantId: restaurant.id,
          orderNumber: sequence.orderSequence,
          orderType: input.orderType,
          status: "PLACED",
          paymentStatus: "PENDING",
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxRatePercent: settings.taxRatePercent,
          taxAmount: totals.taxAmount,
          deliveryCharge: totals.deliveryCharge,
          total: totals.total,
          currency: restaurant.currency,
          customerName: input.customerName?.trim() || null,
          customerPhone: normalizedPhone,
          deliveryAddress:
            input.orderType === "DELIVERY" ? input.address?.trim() || null : null,
          tableId: table?.id ?? null,
          verificationMethod,
          notes: input.notes?.trim() || null,
          idempotencyKey: input.idempotencyKey || null,
          items: {
            create: lines.map((line) => ({
              menuItemId: line.menuItemId,
              name: line.name,
              price: line.price,
              quantity: line.quantity,
              lineTotal: line.lineTotal,
            })),
          },
          statusHistory: {
            create: { fromStatus: null, toStatus: "PLACED", actorType: "CUSTOMER" },
          },
        },
        include: ORDER_INCLUDE,
      });
      await syncTableStatus(tx, table?.id ?? null);
      return order;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && input.idempotencyKey) {
      const existing = await db.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: ORDER_INCLUDE,
      });
      if (existing && existing.restaurantId === restaurant.id) {
        return {
          order: serializeOrder(existing),
          trackingToken: await signTrackToken(existing.id),
          idempotent: true,
        };
      }
    }
    throw error;
  }

  const serialized = serializeOrder(created);
  void emitRealtime(
    [
      REALTIME.staff(created.restaurantId),
      REALTIME.kds(created.restaurantId),
      REALTIME.order(created.restaurantId, created.id),
      REALTIME.track(created.restaurantId, created.id),
    ],
    "order:created",
    { orderId: created.id, order: serializeOrderForGuest(created) },
  );
  void emitRealtime(REALTIME.staff(created.restaurantId), "tables:changed", {});
  await triggerOrderAutomation(created.id, null);
  await Promise.all(lines.map((line) => triggerLowStockAlert(line.menuItemId)));

  return {
    order: serialized,
    trackingToken: await signTrackToken(created.id),
    idempotent: false,
  };
}

/**
 * Marks an order paid exactly once. If it was READY or SERVED, status moves to
 * PAID; a prepaid PLACED/PREPARING order keeps its kitchen status and simply
 * becomes paid, so it never disappears from the KDS.
 */
export async function markOrderPaid(input: {
  orderId: string;
  paymentId?: string | null;
  provider: "RAZORPAY" | "CASH" | "DEMO";
  providerPaymentId?: string | null;
  method?: string | null;
  rawPayload?: Prisma.InputJsonValue;
  actorType: "CUSTOMER" | "STAFF" | "WEBHOOK";
  actorId?: string | null;
}): Promise<{
  order: ReturnType<typeof serializeOrder>;
  changed: boolean;
  alreadyPaid: boolean;
}> {
  const result = await db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: input.orderId } });
    if (!order) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
    if (order.status === "CANCELLED") {
      throw new ApiError(409, "A voided order cannot be paid", "ORDER_CANCELLED");
    }
    if (order.paymentStatus === "PAID") {
      return {
        changed: false,
        alreadyPaid: true,
        previousStatus: order.status,
        tableId: order.tableId,
      };
    }

    const now = new Date();
    let nextStatus: FullOrder["status"] = order.status;
    if (order.status === "READY" || order.status === "SERVED") nextStatus = "PAID";
    const method = input.method ?? input.provider.toLowerCase();

    const changed = await tx.order.updateMany({
      where: { id: order.id, paymentStatus: { not: "PAID" }, status: { not: "CANCELLED" } },
      data: {
        paymentStatus: "PAID",
        paidAt: now,
        paymentMethod: method,
        status: nextStatus,
      },
    });
    if (changed.count !== 1) {
      return {
        changed: false,
        alreadyPaid: true,
        previousStatus: order.status,
        tableId: order.tableId,
      };
    }

    if (input.paymentId) {
      const existingPayment = await tx.payment.findUnique({
        where: { id: input.paymentId },
      });
      if (!existingPayment || existingPayment.orderId !== order.id) {
        throw new ApiError(404, "Payment record not found", "PAYMENT_NOT_FOUND");
      }
      await tx.payment.update({
        where: { id: input.paymentId },
        data: {
          status: "PAID",
          ...(input.providerPaymentId
            ? { providerPaymentId: input.providerPaymentId }
            : {}),
          method,
          ...(input.rawPayload !== undefined ? { rawPayload: input.rawPayload } : {}),
        },
      });
    } else {
      await tx.payment.create({
        data: {
          orderId: order.id,
          provider: input.provider,
          providerPaymentId: input.providerPaymentId ?? null,
          amount: order.total,
          currency: order.currency,
          status: "PAID",
          method,
        },
      });
    }

    if (nextStatus !== order.status) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: nextStatus,
          actorType: input.actorType,
          actorId: input.actorId ?? null,
          note: "Payment confirmed",
        },
      });
    }
    await syncTableStatus(tx, order.tableId);
    return {
      changed: true,
      alreadyPaid: false,
      previousStatus: order.status,
      tableId: order.tableId,
    };
  });

  const full = await fetchFullOrder(input.orderId);
  if (!full) throw new ApiError(404, "Order not found", "ORDER_NOT_FOUND");
  const serialized = serializeOrder(full);
  if (result.changed) {
    void emitRealtime(
      [
        REALTIME.staff(full.restaurantId),
        REALTIME.kds(full.restaurantId),
        REALTIME.order(full.restaurantId, input.orderId),
        REALTIME.track(full.restaurantId, input.orderId),
      ],
      "order:paid",
      { orderId: input.orderId, order: serializeOrderForGuest(full) },
    );
    void emitRealtime(REALTIME.staff(full.restaurantId), "tables:changed", {});
    await triggerOrderAutomation(input.orderId, result.previousStatus, {
      paymentReceived: true,
    });
  }
  return {
    order: serialized,
    changed: result.changed,
    alreadyPaid: result.alreadyPaid,
  };
}

/** Authorizes a customer via their unguessable tracking token or a staff session. */
export async function authorizeOrderAccess(input: {
  order: { id: string };
  trackingToken?: string | null;
  staff?: OrderActor | null;
}): Promise<boolean> {
  if (input.staff) {
    const count = await db.order.count({
      where: {
        id: input.order.id,
        restaurantId: input.staff.restaurantId,
      },
    });
    return count === 1;
  }
  if (!input.trackingToken) return false;
  const payload = await verifyToken(input.trackingToken);
  return Boolean(payload && payload.type === "track" && payload.oid === input.order.id);
}

export { dec };
