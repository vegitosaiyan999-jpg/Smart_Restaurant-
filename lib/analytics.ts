import { db } from "./db";
import { addDays, startOfDayIST } from "./dates";
import { num } from "./money";
import { ORDER_INCLUDE } from "./order-include";
import { serializeOrder } from "./serializers";

export type AnalyticsRange = "today" | "7d" | "30d";

const RANGE_LABELS: Record<AnalyticsRange, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

export async function getDashboardAnalytics(
  restaurantId: string,
  range: AnalyticsRange,
) {
  const now = new Date();
  const today = startOfDayIST(now);
  const spanDays = range === "today" ? 1 : range === "7d" ? 7 : 30;
  const start = range === "today" ? today : addDays(today, -(spanDays - 1));
  const end = addDays(today, 1);
  const previousStart = addDays(start, -spanDays);

  const paidWhere = {
    restaurantId,
    paymentStatus: "PAID" as const,
    paidAt: { gte: start, lt: end },
  };

  const [
    paidOrders,
    previousSalesAgg,
    previousOrdersCount,
    activeOrders,
    unpaidAgg,
    pendingApprovals,
    topItems,
    paymentMix,
    recentOrders,
    allItems,
    settings,
  ] = await Promise.all([
    db.order.findMany({
      where: paidWhere,
      select: { id: true, total: true, paidAt: true, orderType: true },
    }),
    db.order.aggregate({
      where: {
        restaurantId,
        paymentStatus: "PAID",
        paidAt: { gte: previousStart, lt: start },
      },
      _sum: { total: true },
    }),
    db.order.count({
      where: {
        restaurantId,
        paymentStatus: "PAID",
        paidAt: { gte: previousStart, lt: start },
      },
    }),
    db.order.count({
      where: { restaurantId, status: { in: ["PLACED", "PREPARING", "READY"] } },
    }),
    db.order.aggregate({
      where: { restaurantId, status: { not: "CANCELLED" }, paymentStatus: { not: "PAID" } },
      _sum: { total: true },
    }),
    db.approvalRequest.count({
      where: { restaurantId, status: "PENDING", expiresAt: { gt: now } },
    }),
    db.orderItem.groupBy({
      by: ["name"],
      where: { order: paidWhere },
      _sum: { quantity: true, lineTotal: true },
      orderBy: { _sum: { lineTotal: "desc" } },
      take: 6,
    }),
    db.order.groupBy({
      by: ["orderType"],
      where: paidWhere,
      _sum: { total: true },
      _count: { _all: true },
    }),
    db.order.findMany({
      where: { restaurantId },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    db.menuItem.findMany({
      where: { restaurantId },
      select: {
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
      },
    }),
    db.restaurantSettings.findUnique({ where: { restaurantId } }),
  ]);

  const sales = paidOrders.reduce((sum, order) => sum + num(order.total), 0);
  const ordersCount = paidOrders.length;
  const previousSales = num(previousSalesAgg._sum.total ?? 0);
  const percentChange = (current: number, previous: number): number | null =>
    previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;

  const bucketSizeMs = range === "today" ? 3 * 3_600_000 : 86_400_000;
  const bucketCount = range === "today" ? 8 : spanDays;
  const labels: string[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const bucketStart = new Date(start.getTime() + i * bucketSizeMs);
    if (range === "today") {
      const hour = (i * 3) % 24;
      labels.push(
        `${hour % 12 === 0 ? 12 : hour % 12}${hour < 12 ? "am" : "pm"}`,
      );
    } else if (range === "7d") {
      labels.push(
        new Intl.DateTimeFormat("en-IN", {
          weekday: "short",
          timeZone: "Asia/Kolkata",
        }).format(bucketStart),
      );
    } else {
      labels.push(
        new Intl.DateTimeFormat("en-IN", {
          day: "numeric",
          month: "short",
          timeZone: "Asia/Kolkata",
        }).format(bucketStart),
      );
    }
  }
  const series = labels.map((label, index) => ({
    label,
    date: new Date(start.getTime() + index * bucketSizeMs).toISOString(),
    sales: 0,
    orders: 0,
  }));
  for (const order of paidOrders) {
    if (!order.paidAt) continue;
    const index = Math.floor((order.paidAt.getTime() - start.getTime()) / bucketSizeMs);
    if (index >= 0 && index < series.length) {
      series[index]!.sales = Math.round((series[index]!.sales + num(order.total)) * 100) / 100;
      series[index]!.orders += 1;
    }
  }

  const defaultThreshold = settings?.lowStockThreshold ?? 5;
  const lowStock = allItems
    .map((item) => ({
      ...item,
      threshold: item.lowStockThreshold ?? defaultThreshold,
    }))
    .filter((item) => item.stockCount <= item.threshold)
    .sort((a, b) => a.stockCount - b.stockCount)
    .slice(0, 8)
    .map((item) => ({
      id: item.id,
      name: item.name,
      stockCount: item.stockCount,
      threshold: item.threshold,
      isAvailable: item.isAvailable,
    }));

  return {
    generatedAt: now.toISOString(),
    range: {
      key: range,
      label: RANGE_LABELS[range],
      start: start.toISOString(),
      end: end.toISOString(),
    },
    sales: Math.round(sales * 100) / 100,
    orders: ordersCount,
    averageOrderValue: ordersCount > 0 ? Math.round((sales / ordersCount) * 100) / 100 : 0,
    salesChangePercent: percentChange(sales, previousSales),
    ordersChangePercent: percentChange(ordersCount, previousOrdersCount),
    activeOrders,
    unpaidTotal: num(unpaidAgg._sum.total ?? 0),
    pendingApprovals,
    salesSeries: series,
    topItems: topItems.map((item) => ({
      name: item.name,
      quantity: item._sum.quantity ?? 0,
      revenue: num(item._sum.lineTotal ?? 0),
    })),
    paymentMix: paymentMix.map((row) => ({
      orderType: row.orderType,
      orders: row._count._all,
      sales: num(row._sum.total ?? 0),
    })),
    lowStock,
    recentOrders: recentOrders.map(serializeOrder),
    thresholds: { lowStock: defaultThreshold },
  };
}
