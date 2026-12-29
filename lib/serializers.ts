import type { Prisma } from "@prisma/client";
import { decryptPin } from "./crypto";
import { num } from "./money";
import type {
  CategoryDTO,
  DiningTableDTO,
  MenuItemDTO,
  OrderDTO,
  PublicRestaurantDTO,
  ReviewDTO,
  ServiceRequestDTO,
  StaffUserDTO,
} from "./types";

type MenuItemView = Pick<
  Prisma.MenuItemGetPayload<object>,
  | "id"
  | "categoryId"
  | "name"
  | "description"
  | "price"
  | "imageUrl"
  | "isVegetarian"
  | "tags"
  | "isAvailable"
  | "stockCount"
  | "lowStockThreshold"
  | "sortOrder"
  | "imageSize"
  | "imageWidth"
  | "imageHeight"
> & { category?: { name: string } | null };

export function serializeMenuItem(item: MenuItemView): MenuItemDTO {
  return {
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    price: num(item.price),
    imageUrl: item.imageUrl,
    isVegetarian: item.isVegetarian,
    tags: item.tags,
    isAvailable: item.isAvailable,
    stockCount: item.stockCount,
    lowStockThreshold: item.lowStockThreshold,
    sortOrder: item.sortOrder,
    imageSize: item.imageSize,
    imageWidth: item.imageWidth,
    imageHeight: item.imageHeight,
    categoryName: item.category?.name,
  };
}

type CategoryView = Pick<
  Prisma.CategoryGetPayload<object>,
  "id" | "name" | "description" | "sortOrder" | "isActive"
> & {
  menuItems?: MenuItemView[];
  itemCount?: number;
  _count?: { menuItems: number };
};

export function serializeCategory(category: CategoryView): CategoryDTO {
  return {
    id: category.id,
    name: category.name,
    description: category.description,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
    itemCount: category.itemCount ?? category._count?.menuItems ?? category.menuItems?.length,
    menuItems: (category.menuItems ?? []).map(serializeMenuItem),
  };
}

export function serializeStaff(staff: {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: Date;
}): StaffUserDTO {
  return {
    id: staff.id,
    name: staff.name,
    email: staff.email,
    role: staff.role as StaffUserDTO["role"],
    isActive: staff.isActive,
    createdAt: staff.createdAt.toISOString(),
  };
}

export function serializeTable(
  table: Prisma.DiningTableGetPayload<object>,
  extras?: { activeOrderCount?: number; unpaidTotal?: number },
): DiningTableDTO {
  return {
    id: table.id,
    name: table.name,
    capacity: table.capacity,
    pin: decryptPin(table.pinEncrypted),
    pinVersion: table.pinVersion,
    status: table.status,
    sortOrder: table.sortOrder,
    activeOrderCount: extras?.activeOrderCount ?? 0,
    unpaidTotal: extras?.unpaidTotal ?? 0,
  };
}

type OrderInput = Prisma.OrderGetPayload<{
  include: {
    items: true;
    table: { select: { id: true; name: true } };
    statusHistory: { orderBy: { createdAt: "asc" } };
    payments: { orderBy: { createdAt: "desc" } };
    review: { select: { rating: true; comment: true; isPrivate: true } };
  };
}>;

/**
 * Customer-facing view of an order for guest order tracking. Reuses the full
 * serializer then strips internal-only optional fields so guests receive the
 * minimum needed to see their order progress (no internal status history,
 * payment metadata, or private review data).
 */
export function serializeOrderForGuest(order: OrderInput): OrderDTO {
  const dto = serializeOrder(order);
  delete dto.statusHistory;
  delete dto.payments;
  delete dto.review;
  return dto;
}

export function serializeOrder(order: OrderInput): OrderDTO {
  return {
    id: order.id,
    restaurantId: order.restaurantId,
    orderNumber: order.orderNumber,
    orderType: order.orderType,
    status: order.status,
    paymentStatus: order.paymentStatus,
    subtotal: num(order.subtotal),
    discountAmount: num(order.discountAmount),
    taxRatePercent: num(order.taxRatePercent),
    taxAmount: num(order.taxAmount),
    deliveryCharge: num(order.deliveryCharge),
    total: num(order.total),
    currency: order.currency,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryAddress: order.deliveryAddress,
    tableId: order.tableId,
    table: order.table,
    verificationMethod: order.verificationMethod,
    notes: order.notes,
    placedAt: order.placedAt.toISOString(),
    preparingAt: order.preparingAt?.toISOString() ?? null,
    readyAt: order.readyAt?.toISOString() ?? null,
    servedAt: order.servedAt?.toISOString() ?? null,
    paidAt: order.paidAt?.toISOString() ?? null,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    paymentMethod: order.paymentMethod,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    items: order.items.map((item) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      name: item.name,
      price: num(item.price),
      quantity: item.quantity,
      lineTotal: num(item.lineTotal),
      notes: item.notes,
    })),
    statusHistory: order.statusHistory.map((event) => ({
      id: event.id,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      actorType: event.actorType,
      actorId: event.actorId,
      note: event.note,
      createdAt: event.createdAt.toISOString(),
    })),
    payments: order.payments.map((payment) => ({
      id: payment.id,
      provider: payment.provider,
      providerPaymentId: payment.providerPaymentId,
      amount: num(payment.amount),
      status: payment.status,
      method: payment.method,
      createdAt: payment.createdAt.toISOString(),
    })),
    review: order.review,
  };
}

export function serializePublicRestaurant(
  restaurant: Pick<
    Prisma.RestaurantGetPayload<object>,
    "id" | "slug" | "name" | "tagline" | "description" | "address" | "phone" | "currency"
  > & {
    settings: {
      taxRatePercent: Prisma.Decimal;
      deliveryCharge: Prisma.Decimal;
      freeDeliveryThreshold: Prisma.Decimal | null;
      locationRadiusMeters: number;
      wifiName: string | null;
      acceptOrders: boolean;
    } | null;
    tables: Array<{ id: string; name: string; capacity: number }>;
    categories: CategoryView[];
  },
): PublicRestaurantDTO {
  return {
    id: restaurant.id,
    slug: restaurant.slug,
    name: restaurant.name,
    tagline: restaurant.tagline,
    description: restaurant.description,
    address: restaurant.address,
    phone: restaurant.phone,
    currency: restaurant.currency,
    settings: {
      taxRatePercent: num(restaurant.settings?.taxRatePercent ?? 0),
      deliveryCharge: num(restaurant.settings?.deliveryCharge ?? 0),
      freeDeliveryThreshold:
        restaurant.settings?.freeDeliveryThreshold !== null &&
        restaurant.settings?.freeDeliveryThreshold !== undefined
          ? num(restaurant.settings.freeDeliveryThreshold)
          : null,
      locationRadiusMeters: restaurant.settings?.locationRadiusMeters ?? 150,
      wifiName: restaurant.settings?.wifiName ?? null,
      acceptOrders: restaurant.settings?.acceptOrders ?? true,
    },
    tables: restaurant.tables.map((table) => ({
      id: table.id,
      name: table.name,
      capacity: table.capacity,
    })),
    categories: restaurant.categories.map(serializeCategory),
  };
}

export function serializeReview(review: {
  id: string;
  orderId: string;
  tableId: string | null;
  rating: number;
  comment: string | null;
  customerName: string | null;
  isPrivate: boolean;
  actionTakenAt: Date | null;
  actionNote: string | null;
  createdAt: Date;
  order?: { orderNumber: number } | null;
  table?: { name: string } | null;
}): ReviewDTO {
  return {
    id: review.id,
    orderId: review.orderId,
    orderNumber: review.order?.orderNumber,
    tableId: review.tableId,
    tableName: review.table?.name ?? null,
    rating: review.rating,
    comment: review.comment,
    customerName: review.customerName,
    isPrivate: review.isPrivate,
    actionTakenAt: review.actionTakenAt?.toISOString() ?? null,
    actionNote: review.actionNote,
    createdAt: review.createdAt.toISOString(),
  };
}

export function serializeServiceRequest(request: {
  id: string;
  tableId: string | null;
  orderId: string | null;
  type: ServiceRequestDTO["type"];
  note: string | null;
  status: ServiceRequestDTO["status"];
  createdAt: Date;
  resolvedAt: Date | null;
  table?: { name: string } | null;
}): ServiceRequestDTO {
  return {
    id: request.id,
    tableId: request.tableId,
    tableName: request.table?.name ?? null,
    orderId: request.orderId,
    type: request.type,
    note: request.note,
    status: request.status,
    createdAt: request.createdAt.toISOString(),
    resolvedAt: request.resolvedAt?.toISOString() ?? null,
  };
}
