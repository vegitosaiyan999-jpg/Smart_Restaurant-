import type { Prisma } from "@prisma/client";

/** Everything a menu card needs — deliberately excludes uploaded image bytes. */
export const MENU_ITEM_SELECT = {
  id: true,
  categoryId: true,
  name: true,
  description: true,
  price: true,
  imageUrl: true,
  isVegetarian: true,
  tags: true,
  isAvailable: true,
  stockCount: true,
  lowStockThreshold: true,
  sortOrder: true,
  imageSize: true,
  imageWidth: true,
  imageHeight: true,
  category: { select: { name: true } },
} satisfies Prisma.MenuItemSelect;

export const PUBLIC_RESTAURANT_INCLUDE = {
  settings: {
    select: {
      taxRatePercent: true,
      deliveryCharge: true,
      freeDeliveryThreshold: true,
      locationRadiusMeters: true,
      wifiName: true,
      acceptOrders: true,
    },
  },
  tables: {
    where: {},
    orderBy: { sortOrder: "asc" as const },
    select: { id: true, name: true, capacity: true },
  },
  categories: {
    where: { isActive: true },
    orderBy: { sortOrder: "asc" as const },
    select: {
      id: true,
      name: true,
      description: true,
      sortOrder: true,
      isActive: true,
      menuItems: {
        where: { isAvailable: true },
        orderBy: { sortOrder: "asc" as const },
        select: MENU_ITEM_SELECT,
      },
    },
  },
} satisfies Prisma.RestaurantInclude;
