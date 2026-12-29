import type { Prisma } from "@prisma/client";
import { num } from "./money";
import type { OwnerSettingsDTO } from "./types";
import { cloudinaryConfigured } from "./cloudinary";

export function serializeOwnerSettings(
  restaurant: Prisma.RestaurantGetPayload<{ include: { settings: true } }>,
): OwnerSettingsDTO {
  const s = restaurant.settings;
  return {
    restaurant: {
      id: restaurant.id,
      slug: restaurant.slug,
      name: restaurant.name,
      tagline: restaurant.tagline,
      description: restaurant.description,
      address: restaurant.address,
      phone: restaurant.phone,
      email: restaurant.email,
      currency: restaurant.currency,
      isActive: restaurant.isActive,
    },
    settings: {
      taxRatePercent: num(s?.taxRatePercent ?? 0),
      deliveryCharge: num(s?.deliveryCharge ?? 0),
      freeDeliveryThreshold:
        s?.freeDeliveryThreshold === null || s?.freeDeliveryThreshold === undefined
          ? null
          : num(s.freeDeliveryThreshold),
      lowStockThreshold: s?.lowStockThreshold ?? 5,
      latitude: s?.latitude ?? 0,
      longitude: s?.longitude ?? 0,
      locationRadiusMeters: s?.locationRadiusMeters ?? 150,
      wifiName: s?.wifiName ?? null,
      wifiPassword: s?.wifiPassword ?? null,
      printerIp: s?.printerIp ?? null,
      printerPort: s?.printerPort ?? 9100,
      whatsappNumber: s?.whatsappNumber ?? null,
      ownerPinSet: Boolean(s?.ownerPinHash),
      acceptOrders: s?.acceptOrders ?? true,
    },
    integrations: {
      n8n: Boolean(process.env.N8N_WEBHOOK_BASE_URL?.trim()),
      razorpay: Boolean(
        process.env.RAZORPAY_KEY_ID &&
          process.env.RAZORPAY_KEY_SECRET &&
          process.env.RAZORPAY_WEBHOOK_SECRET,
      ),
      paymentsDemo: process.env.PAYMENTS_DEMO_MODE === "true",
      cloudinary: cloudinaryConfigured(),
    },
  };
}
