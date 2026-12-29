"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BadgePercent,
  BellRing,
  CreditCard,
  LayoutGrid,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Users,
  WifiOff,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { io, type Socket } from "socket.io-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch, ensureStaffToken } from "@/lib/client-api";
import { StaffLogoutButton } from "@/components/staff-logout-button";
import { SOCKET_URL, STAFF_SOCKET_EVENTS } from "@/lib/client-constants";
import { formatINR, timeAgo } from "@/lib/utils";
import type {
  DiningTableDTO,
  OrderDTO,
  ServiceRequestDTO,
} from "@/lib/types";

type StaffRole = "OWNER" | "MANAGER" | "CASHIER" | "KITCHEN";

export function ManagerWorkspace({
  staffName,
  role,
}: {
  staffName: string;
  role: StaffRole;
  restaurantId: string;
}) {
  const [tables, setTables] = useState<DiningTableDTO[]>([]);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [requests, setRequests] = useState<ServiceRequestDTO[]>([]);
  const [connection, setConnection] = useState<"connecting" | "online" | "offline">("connecting");
  const [loading, setLoading] = useState(true);
  const [discountOrder, setDiscountOrder] = useState<OrderDTO | null>(null);
  const [printResult, setPrintResult] = useState<PrintResult | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [tablesRes, ordersRes, requestsRes] = await Promise.all([
        apiFetch<{ tables: DiningTableDTO[] }>("/api/tables"),
        apiFetch<{ orders: OrderDTO[] }>("/api/orders?scope=active"),
        apiFetch<{ requests: ServiceRequestDTO[] }>("/api/service-request?status=PENDING"),
      ]);
      setTables(tablesRes.tables);
      setOrders(ordersRes.orders);
      setRequests(requestsRes.requests);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not refresh the workspace");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let disposed = false;
    void (async () => {
      const token = await ensureStaffToken();
      if (disposed) return;
      const socket = io(SOCKET_URL, {
        transports: ["websocket", "polling"],
        auth: token ? { token } : undefined,
      });
      socketRef.current = socket;
      socket.on("connect", () => {
        setConnection("online");
        socket.emit("join:staff", { token }, (ack: { ok: boolean }) => {
          if (!ack?.ok) setConnection("offline");
        });
      });
      socket.on("disconnect", () => setConnection("offline"));
      socket.on("session:revoked", () => setConnection("offline"));
      for (const event of STAFF_SOCKET_EVENTS) {
        socket.on(event, () => void refresh());
      }
    })();
    return () => {
      disposed = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [refresh]);

  const unpaidOrders = useMemo(
    () => orders.filter((o) => o.paymentStatus !== "PAID" && o.status !== "CANCELLED"),
    [orders],
  );
  const totalUnpaid = useMemo(
    () => unpaidOrders.reduce((sum, o) => sum + o.total, 0),
    [unpaidOrders],
  );

  async function startShift() {
    try {
      const result = await apiFetch<{ tables: DiningTableDTO[]; message: string }>(
        "/api/tables/shift-start",
        { method: "PATCH" },
      );
      setTables(result.tables);
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start the shift");
    }
  }

  async function resolveRequest(request: ServiceRequestDTO) {
    try {
      await apiFetch(`/api/service-request/${request.id}`, { method: "PATCH" });
      setRequests((prev) => prev.filter((r) => r.id !== request.id));
      toast.success("Marked resolved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not resolve the request");
    }
  }

  async function printReceipt(order: OrderDTO) {
    try {
      const result = await apiFetch<PrintResult>(`/api/orders/${order.id}/print`, { method: "POST" });
      setPrintResult({ ...result, orderNumber: order.orderNumber, total: order.total });
      if (result.printed) toast.success("Receipt sent to printer");
      else toast.message("Printer unreachable — PDF fallback ready");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Printing failed");
    }
  }

  async function markCashPaid(order: OrderDTO) {
    try {
      await apiFetch(`/api/payment/cash`, {
        method: "POST",
        body: JSON.stringify({ orderId: order.id }),
      });
      toast.success(`Order #${order.orderNumber} marked paid (cash)`);
      void refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not mark paid");
    }
  }

  async function voidOrder(order: OrderDTO) {
    const reason = window.prompt(`Void order #${order.orderNumber}? Give a reason (required):`);
    if (!reason || reason.trim().length < 3) {
      toast.error("A reason is required to void an order");
      return;
    }
    try {
      await apiFetch(`/api/orders/${order.id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      toast.success(`Order #${order.orderNumber} voided`);
      void refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not void the order");
    }
  }

  return (
    <main className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary text-cream">
              <ReceiptText className="h-5.5 w-5.5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold leading-tight">Manager workspace</h1>
              <p className="text-xs text-muted-foreground">
                {staffName} · {role.toLowerCase()} · {unpaidOrders.length} open {unpaidOrders.length === 1 ? "bill" : "bills"} · {formatINR(totalUnpaid)} due
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StaffLogoutButton />
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                connection === "online"
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
              }`}
            >
              {connection === "online" ? (
                <>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" /> Reconnecting
                </>
              )}
            </span>
            <Button variant="outline" size="sm" onClick={() => void refresh()} aria-label="Refresh">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
            <Button size="sm" onClick={() => void startShift()}>
              <RotateCcw className="h-3.5 w-3.5" /> Start shift
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Tabs defaultValue="tables">
          <TabsList>
            <TabsTrigger value="tables">
              <LayoutGrid className="h-3.5 w-3.5" /> Tables
            </TabsTrigger>
            <TabsTrigger value="orders">
              <ReceiptText className="h-3.5 w-3.5" /> Orders
            </TabsTrigger>
            <TabsTrigger value="requests">
              <BellRing className="h-3.5 w-3.5" /> Requests
              {requests.length > 0 && (
                <span className="ml-1 rounded-full bg-ember-500 px-1.5 text-[10px] font-bold text-white">
                  {requests.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="tables">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {tables.map((table) => (
                <article
                  key={table.id}
                  className="rounded-2xl border border-border bg-card p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <div
                        className={`grid h-9 w-9 place-items-center rounded-xl text-sm font-bold ${
                          table.status === "OCCUPIED"
                            ? "bg-ember-50 text-ember-700"
                            : "bg-forest-50 text-forest-700"
                        }`}
                      >
                        <Users className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold">{table.name}</p>
                        <p className="text-[11px] text-muted-foreground">seats {table.capacity}</p>
                      </div>
                    </div>
                    <Badge variant={table.status === "OCCUPIED" ? "accent" : "success"}>
                      {table.status === "OCCUPIED" ? "Occupied" : "Free"}
                    </Badge>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-dashed border-border pt-2.5 text-xs">
                    <span className="text-muted-foreground">
                      {table.activeOrderCount} open {table.activeOrderCount === 1 ? "order" : "orders"}
                    </span>
                    {table.unpaidTotal > 0 && (
                      <span className="font-semibold text-ember-600">{formatINR(table.unpaidTotal)} due</span>
                    )}
                  </div>
                  {table.pin && (
                    <p className="mt-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-center text-[11px] text-muted-foreground">
                      Table PIN: <span className="font-bold tracking-widest text-foreground">{table.pin}</span>
                    </p>
                  )}
                </article>
              ))}
              {tables.length === 0 && !loading && (
                <div className="col-span-full rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
                  No tables yet. Start a shift to activate tables with fresh PINs.
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value="orders">
            <div className="grid gap-3">
              {unpaidOrders.length === 0 && !loading && (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
                  All settled. New orders appear here the moment guests check out.
                </div>
              )}
              {unpaidOrders.map((order) => (
                <article key={order.id} className="rounded-2xl border border-border bg-card p-4 shadow-card sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-base font-bold">#{order.orderNumber}</p>
                        <Badge variant={order.status === "READY" ? "success" : order.status === "PLACED" ? "info" : "secondary"}>
                          {order.status.replace("_", " ").toLowerCase()}
                        </Badge>
                        <Badge variant="outline">{order.orderType.replace("_", "-").toLowerCase()}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {order.table ? `${order.table.name} · ` : ""}
                        {order.customerName ?? "Guest"} · placed {timeAgo(order.placedAt)}
                      </p>
                    </div>
                    <p className="text-lg font-bold tabular-nums">{formatINR(order.total)}</p>
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-dashed border-border pt-3 text-[13px] text-muted-foreground">
                    {order.items.map((item) => (
                      <li key={item.id}>
                        <span className="font-semibold text-foreground">×{item.quantity}</span> {item.name}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setDiscountOrder(order)}>
                      <BadgePercent className="h-3.5 w-3.5" /> Discount
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void printReceipt(order)}>
                      <Printer className="h-3.5 w-3.5" /> Print
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void markCashPaid(order)}>
                      <CreditCard className="h-3.5 w-3.5" /> Cash paid
                    </Button>
                    <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => void voidOrder(order)}>
                      <XCircle className="h-3.5 w-3.5" /> Void
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="requests">
            <div className="grid gap-3">
              {requests.length === 0 && !loading && (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
                  No pending service requests. Tables are calm.
                </div>
              )}
              {requests.map((request) => (
                <article key={request.id} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-card">
                  <div className="flex items-center gap-3">
                    <div className="grid h-9 w-9 place-items-center rounded-xl bg-ember-50 text-ember-600">
                      <BellRing className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold">
                        {request.type === "WAITER" ? "Call waiter" : request.type === "BILL" ? "Request bill" : "Ask for WiFi"}
                        {request.tableName ? ` · ${request.tableName}` : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {request.note ?? "No note"} · {timeAgo(request.createdAt)}
                      </p>
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void resolveRequest(request)}>
                    <Sparkles className="h-3.5 w-3.5" /> Resolve
                  </Button>
                </article>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {discountOrder && (
        <DiscountDialog
          order={discountOrder}
          onClose={() => setDiscountOrder(null)}
          onApplied={() => {
            setDiscountOrder(null);
            void refresh();
          }}
        />
      )}

      {printResult && (
        <Dialog open onOpenChange={(open) => !open && setPrintResult(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Printer className="h-5 w-5 text-forest-700" />
                {printResult.printed ? "Receipt printed" : "Print fallback"}
              </DialogTitle>
              <DialogDescription>
                Order #{printResult.orderNumber} · {formatINR(printResult.total)}
              </DialogDescription>
            </DialogHeader>
            {printResult.printed ? (
              <p className="text-sm text-muted-foreground">
                Raw ESC/POS receipt sent to the thermal printer.
              </p>
            ) : (
              <div className="space-y-3">
                <p className="rounded-lg bg-amber-50 p-3 text-[13px] leading-snug text-amber-800">
                  {printResult.message}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button asChild variant="outline">
                    <a href={printResult.pdfUrl} target="_blank" rel="noreferrer">
                      <ReceiptText className="h-4 w-4" /> PDF receipt
                    </a>
                  </Button>
                  {printResult.whatsappUrl && (
                    <Button asChild variant="outline">
                      <a href={printResult.whatsappUrl} target="_blank" rel="noreferrer">
                        WhatsApp bill
                      </a>
                    </Button>
                  )}
                </div>
                <Button variant="ghost" size="sm" onClick={() => void printReceipt({ id: printResult.orderId } as OrderDTO)}>
                  <RotateCcw className="h-3.5 w-3.5" /> Re-print
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </main>
  );
}

type PrintResult = {
  printed: boolean;
  fallback?: boolean;
  message: string;
  pdfUrl: string;
  whatsappUrl?: string | null;
  orderId?: string;
  orderNumber: number;
  total: number;
};

function DiscountDialog({
  order,
  onClose,
  onApplied,
}: {
  order: OrderDTO;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [type, setType] = useState<"PERCENT" | "AMOUNT">("PERCENT");
  const [value, setValue] = useState("10");
  const [reason, setReason] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsApproval, setNeedsApproval] = useState(false);
  const [approval, setApproval] = useState<{ id: string; status: string } | null>(null);

  const numericValue = Number(value) || 0;
  const estimated =
    type === "PERCENT"
      ? Math.round(order.subtotal * (numericValue / 100) * 100) / 100
      : Math.min(numericValue, order.subtotal);
  const percent = order.subtotal > 0 ? (estimated / order.subtotal) * 100 : 0;

  async function apply() {
    if (reason.trim().length < 3) {
      toast.error("Add a short reason (required for the audit log)");
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/api/orders/${order.id}/discount`, {
        method: "POST",
        body: JSON.stringify({ type, value: numericValue, reason, ownerPin: ownerPin || undefined }),
      });
      toast.success("Discount applied and logged");
      onApplied();
    } catch (error) {
      if (error instanceof Error && /owner|approval/i.test(error.message)) {
        setNeedsApproval(true);
      }
      toast.error(error instanceof Error ? error.message : "Could not apply the discount");
    } finally {
      setBusy(false);
    }
  }

  async function requestApproval() {
    setBusy(true);
    try {
      const result = await apiFetch<{ approval: { id: string; status: string } }>(
        `/api/orders/${order.id}/approval-request`,
        {
          method: "POST",
          body: JSON.stringify({ type, value: numericValue, reason }),
        },
      );
      setApproval(result.approval);
      toast.success("Approval requested — the owner can approve on their dashboard");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not request approval");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BadgePercent className="h-5 w-5 text-forest-700" /> Discount · #{order.orderNumber}
          </DialogTitle>
          <DialogDescription>
            Subtotal {formatINR(order.subtotal)}. Every discount is logged with your name and a reason — visible only to the owner.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/70 p-1">
            {(["PERCENT", "AMOUNT"] as const).map((option) => (
              <button
                key={option}
                onClick={() => setType(option)}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition-all ${
                  type === option ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                }`}
              >
                {option === "PERCENT" ? "% off" : "₹ off"}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            <Label htmlFor="discount-value">{type === "PERCENT" ? "Percentage" : "Amount (₹)"}</Label>
            <Input
              id="discount-value"
              type="number"
              min={0}
              max={type === "PERCENT" ? 100 : order.subtotal}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="discount-reason">Reason (logged)</Label>
            <Textarea
              id="discount-reason"
              placeholder="Regular guest, loyalty card, complaint recovery…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="rounded-xl bg-muted/60 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Discount</span>
              <span className="font-semibold">{formatINR(estimated)} ({percent.toFixed(1)}%)</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="text-muted-foreground">New total (est.)</span>
              <span className="font-semibold">{formatINR(Math.max(0, order.total - estimated))}</span>
            </div>
          </div>
          {needsApproval && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <p className="text-[13px] font-semibold text-amber-800">
                Discounts over 15% need owner approval.
              </p>
              <Input
                placeholder="Owner PIN (4 digits)"
                inputMode="numeric"
                maxLength={4}
                value={ownerPin}
                onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
              {approval ? (
                <p className="text-[11px] text-amber-700">
                  Approval requested ({approval.status.toLowerCase()}). The owner can approve it on their dashboard, or enter their PIN above.
                </p>
              ) : (
                <Button variant="outline" size="sm" className="w-full" onClick={() => void requestApproval()} disabled={busy}>
                  Request owner approval instead
                </Button>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void apply()} disabled={busy || numericValue <= 0}>
              {busy ? "Applying…" : "Apply discount"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
