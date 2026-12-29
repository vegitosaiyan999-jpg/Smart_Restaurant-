import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { num } from "./money";
import { serializeTable } from "./serializers";
import type { DiningTableDTO } from "./types";

/**
 * An order still occupies a table until it is either cancelled or fully paid
 * and served. A prepaid order waiting for the kitchen remains open.
 */
export const OPEN_TABLE_ORDER: Prisma.OrderWhereInput = {
  status: { not: "CANCELLED" },
  OR: [
    { status: { in: ["PLACED", "PREPARING", "READY"] } },
    { paymentStatus: { not: "PAID" } },
    { servedAt: null },
  ],
};

type DbClient = Prisma.TransactionClient | typeof db;

export async function syncTableStatus(client: DbClient, tableId: string | null) {
  if (!tableId) return;
  const table = await client.diningTable.findUnique({
    where: { id: tableId },
    select: { id: true, status: true },
  });
  if (!table) return;
  const openCount = await client.order.count({
    where: { ...OPEN_TABLE_ORDER, tableId },
  });
  const next = openCount > 0 ? "OCCUPIED" : "AVAILABLE";
  if (table.status !== next) {
    await client.diningTable.update({ where: { id: tableId }, data: { status: next } });
  }
}

export async function listTablesForStaff(restaurantId: string): Promise<DiningTableDTO[]> {
  const [tables, openOrders] = await Promise.all([
    db.diningTable.findMany({
      where: { restaurantId },
      orderBy: { sortOrder: "asc" },
    }),
    db.order.findMany({
      where: { ...OPEN_TABLE_ORDER, restaurantId, tableId: { not: null } },
      select: { tableId: true, total: true, paymentStatus: true },
    }),
  ]);
  const stats = new Map<string, { count: number; unpaid: number }>();
  for (const order of openOrders) {
    if (!order.tableId) continue;
    const current = stats.get(order.tableId) ?? { count: 0, unpaid: 0 };
    current.count += 1;
    if (order.paymentStatus !== "PAID") current.unpaid += num(order.total);
    stats.set(order.tableId, current);
  }
  return tables.map((table) => {
    const stat = stats.get(table.id);
    return serializeTable(table, {
      activeOrderCount: stat?.count ?? 0,
      unpaidTotal: Math.round((stat?.unpaid ?? 0) * 100) / 100,
    });
  });
}
