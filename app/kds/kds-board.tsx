"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChefHat,
  Check,
  Flame,
  RefreshCw,
  Sparkles,
  UtensilsCrossed,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { io, type Socket } from "socket.io-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch, ensureStaffToken } from "@/lib/client-api";
import { StaffLogoutButton } from "@/components/staff-logout-button";
import { SOCKET_URL, STAFF_SOCKET_EVENTS } from "@/lib/client-constants";
import { minutesSince, timeAgo } from "@/lib/utils";
import type { OrderDTO } from "@/lib/types";
import {
  cacheActiveOrders,
  enqueueAction,
  makeClientActionId,
  readCachedOrders,
  readQueue,
  removeQueuedAction,
  type QueuedAction,
} from "@/lib/kds-offline";

const COLUMN_STATUS = ["PLACED", "PREPARING", "READY"] as const;
type Column = (typeof COLUMN_STATUS)[number];

const COLUMN_META: Record<Column, { title: string; hint: string; icon: typeof Flame }> = {
  PLACED: { title: "New orders", hint: "Tap to start cooking", icon: Flame },
  PREPARING: { title: "In the kitchen", hint: "Tap when plated", icon: ChefHat },
  READY: { title: "Ready to serve", hint: "Waiting for the runner", icon: Sparkles },
};

const NEXT_STATUS: Record<Column, "PREPARING" | "READY" | "SERVED"> = {
  PLACED: "PREPARING",
  PREPARING: "READY",
  READY: "SERVED",
};

export function KdsBoard({ staffName }: { staffName: string }) {
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [connection, setConnection] = useState<"connecting" | "online" | "offline">("connecting");
  const [queue, setQueue] = useState<QueuedAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  const upsertOrder = useCallback((order: OrderDTO) => {
    setOrders((prev) => {
      const next = prev.filter((o) => o.id !== order.id);
      if (order.status !== "CANCELLED") next.push(order);
      return next.sort((a, b) => (a.placedAt > b.placedAt ? 1 : -1));
    });
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const data = await apiFetch<{ orders: OrderDTO[] }>("/api/kds/orders");
      setOrders(data.orders);
      void cacheActiveOrders(data.orders);
    } catch {
      // Keep the cached board visible; the offline banner explains the state.
    } finally {
      setLoading(false);
    }
  }, []);

  const flushQueue = useCallback(async () => {
    const pending = readQueue();
    if (pending.length === 0) return;
    setSyncing(true);
    try {
      const data = await apiFetch<{ results: { clientActionId: string; ok: boolean }[] }>(
        "/api/kds/sync",
        {
          method: "POST",
          body: JSON.stringify({ actions: pending }),
        },
      );
      for (const result of data.results) {
        if (result.ok) removeQueuedAction(result.clientActionId);
      }
      setQueue(readQueue());
      await fetchOrders();
      toast.success("Offline actions synced");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not sync offline actions — they stay queued.",
      );
    } finally {
      setSyncing(false);
    }
  }, [fetchOrders]);

  // Boot: load cache first for an instant offline-safe render, then live data.
  useEffect(() => {
    void (async () => {
      const cached = await readCachedOrders<OrderDTO>();
      if (cached && cached.length > 0) {
        setOrders(cached.sort((a, b) => (a.placedAt > b.placedAt ? 1 : -1)));
        setLoading(false);
      }
      setQueue(readQueue());
      await fetchOrders();
    })();
  }, [fetchOrders]);

  // Socket lifecycle with reconnection-driven queue flush.
  useEffect(() => {
    let disposed = false;
    void (async () => {
      const token = await ensureStaffToken();
      if (disposed) return;
      const socket = io(SOCKET_URL, {
        transports: ["websocket", "polling"],
        auth: token ? { token } : undefined,
        reconnectionDelay: 1500,
        reconnectionDelayMax: 10_000,
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        setConnection("online");
        socket.emit("join:staff", { token }, (ack: { ok: boolean; role?: string }) => {
          if (!ack?.ok) {
            setConnection("offline");
            return;
          }
          void flushQueue();
        });
      });
      socket.on("disconnect", () => setConnection("offline"));
      socket.on("connect_error", () => setConnection("offline"));
      socket.on("session:revoked", () => setConnection("offline"));

      for (const event of STAFF_SOCKET_EVENTS) {
        socket.on(event, (payload: { orderId?: string; order?: OrderDTO }) => {
          if (event.startsWith("order:") && payload?.order) upsertOrder(payload.order);
          if (event === "order:created" && payload.order) void fetchOrders();
          if (event === "order:status" && payload.order) upsertOrder(payload.order);
        });
      }
    })();
    return () => {
      disposed = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [fetchOrders, flushQueue, upsertOrder]);

  // Poll as a safety net while the socket is down so the board never goes stale.
  useEffect(() => {
    if (connection !== "offline") return;
    const timer = window.setInterval(() => {
      void fetchOrders();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [connection, fetchOrders]);

  const grouped = useMemo(() => {
    const map: Record<Column, OrderDTO[]> = { PLACED: [], PREPARING: [], READY: [] };
    for (const order of orders) {
      if (order.status in map) map[order.status as Column].push(order);
    }
    return map;
  }, [orders]);

  const advance = useCallback(
    (order: OrderDTO) => {
      const to = NEXT_STATUS[order.status as Column];
      if (!to) return;
      const clientActionId = makeClientActionId(order.id, to);
      const optimistic: OrderDTO = {
        ...order,
        status: to === "SERVED" ? "SERVED" : (to as OrderDTO["status"]),
        preparingAt: to === "PREPARING" ? new Date().toISOString() : order.preparingAt,
        readyAt: to === "READY" ? new Date().toISOString() : order.readyAt,
        servedAt: to === "SERVED" ? new Date().toISOString() : order.servedAt,
        updatedAt: new Date().toISOString(),
      };
      upsertOrder(optimistic);

      if (connection === "offline") {
        const nextQueue = enqueueAction({
          orderId: order.id,
          status: to,
          clientActionId,
          queuedAt: new Date().toISOString(),
        });
        setQueue(nextQueue);
        toast.info("Saved offline — will sync when the connection returns", {
          icon: <WifiOff className="h-4 w-4" />,
        });
        return;
      }

      void (async () => {
        try {
          const data = await apiFetch<{ order: OrderDTO }>(`/api/orders/${order.id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: to, clientActionId }),
          });
          upsertOrder(data.order);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Update failed");
          upsertOrder(order);
          const nextQueue = enqueueAction({
            orderId: order.id,
            status: to,
            clientActionId,
            queuedAt: new Date().toISOString(),
          });
          setQueue(nextQueue);
        }
      })();
    },
    [connection, upsertOrder],
  );

  const connectionBadge = {
    connecting: (
      <Badge variant="secondary">
        <RefreshCw className="h-3 w-3 animate-spin" /> Connecting
      </Badge>
    ),
    online: (
      <Badge variant="success">
        <Wifi className="h-3 w-3" /> Live
      </Badge>
    ),
    offline: (
      <Badge variant="danger">
        <WifiOff className="h-3 w-3" /> Offline
      </Badge>
    ),
  }[connection];

  return (
    <main className="min-h-dvh bg-[#f4f1e9]">
      {connection === "offline" && (
        <div className="flex items-center justify-center gap-2 bg-red-600 px-4 py-2.5 text-sm font-semibold text-white">
          <WifiOff className="h-4 w-4" />
          Offline — taps are queued on this tablet and sync automatically
          {queue.length > 0 && ` (${queue.length} waiting)`}
        </div>
      )}
      <header className="sticky top-0 z-20 border-b border-border bg-[#f4f1e9]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary text-cream">
              <ChefHat className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-semibold leading-tight">Kitchen display</h1>
              <p className="text-xs text-muted-foreground">
                {orders.length} active {orders.length === 1 ? "ticket" : "tickets"} · signed in as {staffName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StaffLogoutButton />
            {queue.length > 0 && (
              <Badge variant="warning">
                {queue.length} queued offline
              </Badge>
            )}
            {connectionBadge}
            <Button variant="outline" size="sm" onClick={() => void fetchOrders()} aria-label="Refresh orders">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-4 px-4 py-6 sm:px-6 lg:grid-cols-3">
        {COLUMN_STATUS.map((column) => {
          const meta = COLUMN_META[column];
          const Icon = meta.icon;
          const columnOrders = grouped[column];
          return (
            <section key={column} className="flex flex-col rounded-2xl border border-border bg-card/70">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div className="flex items-center gap-2">
                  <Icon className="h-4.5 w-4.5 text-forest-700" />
                  <h2 className="text-sm font-semibold">{meta.title}</h2>
                </div>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold tabular-nums">
                  {columnOrders.length}
                </span>
              </div>
              <p className="px-4 pt-2 text-[11px] text-muted-foreground">{meta.hint}</p>
              <div className="flex-1 space-y-3 p-4">
                {columnOrders.length === 0 && (
                  <div className="grid place-items-center rounded-xl border border-dashed border-border py-10 text-center">
                    <UtensilsCrossed className="h-6 w-6 text-muted-foreground/40" />
                    <p className="mt-2 text-xs text-muted-foreground">Nothing here yet</p>
                  </div>
                )}
                {columnOrders.map((order) => {
                  const age = minutesSince(order.placedAt);
                  const urgent = age >= 15;
                  return (
                    <article
                      key={order.id}
                      className={`rounded-xl border bg-card p-4 shadow-card transition-all duration-200 hover:shadow-lift ${
                        urgent ? "border-ember-300" : "border-border"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-base font-bold leading-none">#{order.orderNumber}</p>
                          <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
                            {order.table ? order.table.name : order.orderType.replace("_", "-").toLowerCase()}
                            {" · "}
                            {timeAgo(order.placedAt)}
                          </p>
                        </div>
                        {urgent && (
                          <Badge variant="danger">
                            <Flame className="h-3 w-3" /> {age}m
                          </Badge>
                        )}
                      </div>
                      <ul className="mt-3 space-y-1.5 border-t border-dashed border-border pt-2.5">
                        {order.items.map((item) => (
                          <li key={item.id} className="flex items-baseline justify-between gap-2 text-[13px]">
                            <span className="font-medium">
                              <span className="mr-1.5 inline-block rounded bg-forest-50 px-1.5 py-0.5 text-[11px] font-bold text-forest-700">
                                ×{item.quantity}
                              </span>
                              {item.name}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {order.notes && (
                        <p className="mt-2.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-800">
                          📝 {order.notes}
                        </p>
                      )}
                      <Button
                        className="mt-3 w-full"
                        size="sm"
                        onClick={() => advance(order)}
                        variant={column === "READY" ? "accent" : "default"}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {column === "PLACED" && "Start cooking"}
                        {column === "PREPARING" && "Mark ready"}
                        {column === "READY" && "Mark served"}
                      </Button>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <footer className="mx-auto max-w-7xl px-4 pb-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-xs text-muted-foreground">
          <p>
            Tickets cache in IndexedDB on this tablet. Offline taps are stored locally and
            flushed to the server with idempotency keys — no duplicate transitions.
          </p>
          {queue.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => void flushQueue()} disabled={syncing}>
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing…" : `Sync ${queue.length} queued`}
            </Button>
          )}
        </div>
      </footer>
    </main>
  );
}
