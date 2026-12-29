import type { Prisma } from "@prisma/client";

export const ORDER_INCLUDE = {
  items: true,
  table: { select: { id: true, name: true } },
  statusHistory: { orderBy: { createdAt: "asc" as const } },
  payments: { orderBy: { createdAt: "desc" as const } },
  review: { select: { rating: true, comment: true, isPrivate: true } },
} satisfies Prisma.OrderInclude;

export type FullOrder = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
