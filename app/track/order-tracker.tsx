"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  CheckCircle2,
  ChefHat,
  CreditCard,
  Printer,
  QrCode,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { io, type Socket } from "socket.io-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/client-api";
import { SOCKET_URL } from "@/lib/client-constants";
import { formatINR } from "@/lib/utils";
import type { OrderDTO } from "@/lib/types";

const STAGES = [
  { key: "PLACED", label: "Order received", icon: CheckCircle2 },
  { key: "PREPARING", label: "In the kitchen", icon: ChefHat },
  { key: "READY", label: "Ready", icon: Sparkles },
  { key: "SERVED", label: "Served / collected", icon: UtensilsCrossed },
  { key: "PAID", label: "Paid", icon: CreditCard },
] as const;

const stageIndex: Record<string, number> = {
  PLACED: 0,
  PREPARING: 1,
  READY: 2,
  SERVED: 3,
  PAID: 4,
  CANCELLED: -1,
};

export function OrderTracker({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<OrderDTO | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payment, setPayment] = useState<PaymentPayload | null>(null);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("token");
    if (t) {
      setToken(t);
      sessionStorage.setItem(`sro_track_${orderId}`, t);
    } else {
      const stored = sessionStorage.getItem(`sro_track_${orderId}`);
      if (stored) setToken(stored);
    }
  }, [orderId]);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    apiFetch<{ order: OrderDTO }>(`/api/orders/${orderId}?token=${encodeURIComponent(token)}`)
      .then((data) => {
        if (alive) setOrder(data.order);
      })
      .catch((error) => {
        if (alive) setLoadError(error instanceof Error ? error.message : "Could not load the order");
      });
    return () => {
      alive = false;
    };
  }, [orderId, token]);

  useEffect(() => {
    if (!token || !order) return;
    const socket = io(SOCKET_URL, {
      transports: ["websocket", "polling"],
      reconnectionDelay: 1500,
    });
    socketRef.current = socket;
    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.emit("track:order", { orderId, token }, (ack: { ok: boolean }) => {
      if (ack?.ok) {
        socket.on("order:status", (payload: { orderId: string; order: OrderDTO }) => {
          if (payload.orderId === orderId) setOrder(payload.order);
        });
        socket.on("order:paid", (payload: { orderId: string; order: OrderDTO }) => {
          if (payload.orderId === orderId) setOrder(payload.order);
        });
      }
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, order, orderId]);

  const currentStage = order ? stageIndex[order.status] ?? 0 : -1;
  const statusLabel = useMemo(() => {
    if (!order) return "…";
    if (order.status === "CANCELLED") return "Voided by staff";
    return STAGES[stageIndex[order.status] ?? 0]?.label ?? order.status;
  }, [order]);

  async function initiatePayment() {
    if (!token) return;
    setPaying(true);
    try {
      const result = await apiFetch<{ payment: PaymentPayload }>("/api/payment/initiate", {
        method: "POST",
        body: JSON.stringify({ orderId, trackingToken: token }),
      });
      setPayment(result.payment);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start payment");
    } finally {
      setPaying(false);
    }
  }

  async function confirmDemoPayment() {
    if (!token || !payment) return;
    setPaying(true);
    try {
      const result = await apiFetch<{ order: OrderDTO }>("/api/payment/demo-confirm", {
        method: "POST",
        body: JSON.stringify({ orderId, trackingToken: token }),
      });
      setOrder(result.order);
      setPayment(null);
      toast.success("Payment confirmed — thank you!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Payment failed");
    } finally {
      setPaying(false);
    }
  }

  if (loadError) {
    return (
      <main className="grid min-h-dvh place-items-center px-5">
        <div className="max-w-sm text-center">
          <QrCode className="mx-auto h-10 w-10 text-ember-500" />
          <h1 className="mt-4 text-xl font-semibold">Can&apos;t open this order</h1>
          <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
          <Button asChild className="mt-5" variant="outline">
            <Link href="/m">Back to the menu</Link>
          </Button>
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="grid min-h-dvh place-items-center px-5">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-forest-300 border-t-forest-700" />
          <p className="mt-4 text-sm text-muted-foreground">Loading your order…</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh pb-10">
      <header className="border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-cream">
              <UtensilsCrossed className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-[17px] font-semibold leading-tight">Order #{order.orderNumber}</h1>
              <p className="text-xs text-muted-foreground">
                {order.table ? `${order.table.name} · dine-in` : order.orderType.toLowerCase()}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                connected ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
              }`}
            >
              {connected ? (
                <>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" /> Offline
                </>
              )}
            </span>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-2xl px-4 pt-6 sm:px-6">
        <section className="rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Status</p>
              <p className="mt-0.5 text-xl font-semibold">{statusLabel}</p>
            </div>
            <Badge
              variant={
                order.paymentStatus === "PAID"
                  ? "success"
                  : order.paymentStatus === "FAILED"
                    ? "danger"
                    : "warning"
              }
            >
              {order.paymentStatus === "PAID" ? "Paid" : order.paymentStatus === "FAILED" ? "Payment failed" : "Payment pending"}
            </Badge>
          </div>

          <ol className="mt-6 space-y-0">
            {STAGES.map((stage, index) => {
              const done = index < currentStage;
              const active = index === currentStage;
              const Icon = stage.icon;
              return (
                <li key={stage.key} className="relative flex gap-3 pb-5 last:pb-0">
                  {index < STAGES.length - 1 && (
                    <span
                      className={`absolute left-[15px] top-8 h-[calc(100%-16px)] w-0.5 ${
                        done ? "bg-forest-400" : "bg-border"
                      }`}
                      aria-hidden
                    />
                  )}
                  <span
                    className={`relative z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 transition-colors ${
                      done
                        ? "border-forest-400 bg-forest-50 text-forest-700"
                        : active
                          ? "border-ember-400 bg-ember-50 text-ember-600"
                          : "border-border bg-background text-muted-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="pt-1">
                    <p className={`text-sm font-semibold ${active ? "text-foreground" : "text-muted-foreground"}`}>
                      {stage.label}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {stage.key === "PLACED"
                        ? "Ticket sent to the kitchen"
                        : stage.key === "PREPARING"
                          ? "Chefs are cooking your dishes"
                          : stage.key === "READY"
                            ? "Your food is plated and waiting"
                            : stage.key === "SERVED"
                              ? "Enjoy your meal!"
                              : "Thanks for dining with us"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="mt-4 rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <ShoppingBag className="h-4 w-4 text-forest-700" /> Items
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            {order.items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  <span className="mr-2 inline-block rounded-md bg-forest-50 px-1.5 py-0.5 text-[11px] font-semibold text-forest-700">
                    ×{item.quantity}
                  </span>
                  {item.name}
                </span>
                <span className="font-medium tabular-nums">{formatINR(item.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 space-y-1.5 border-t border-dashed border-border pt-3 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span>
              <span>{formatINR(order.subtotal)}</span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span>−{formatINR(order.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-muted-foreground">
              <span>Tax ({order.taxRatePercent}%)</span>
              <span>{formatINR(order.taxAmount)}</span>
            </div>
            {order.deliveryCharge > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Delivery</span>
                <span>{formatINR(order.deliveryCharge)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 text-base font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{formatINR(order.total)}</span>
            </div>
          </div>
        </section>

        <section className="mt-4 grid gap-2.5">
          {order.paymentStatus !== "PAID" && order.status !== "CANCELLED" && (
            <>
              <Button size="lg" onClick={initiatePayment} disabled={paying}>
                <CreditCard className="h-4 w-4" /> Pay {formatINR(order.total)} now
              </Button>
              {payment && (
                <div className="rounded-2xl border border-border bg-card p-5 text-center shadow-card">
                  {payment.mode === "demo" ? (
                    <>
                      <p className="text-sm font-semibold">Scan the UPI QR to pay</p>
                      {payment.qrDataUrl && (
                        <Image
                          src={payment.qrDataUrl}
                          alt="UPI QR code"
                          width={208}
                          height={208}
                          className="mx-auto mt-3 h-52 w-52 rounded-xl border border-border bg-white p-2"
                        />
                      )}
                      <p className="mt-3 text-xs text-muted-foreground">
                        Demo mode: scan with any UPI app, then confirm below. In production
                        this is a live Razorpay UPI QR with webhook confirmation.
                      </p>
                      <Button className="mt-4" onClick={confirmDemoPayment} disabled={paying}>
                        {paying ? "Confirming…" : "I've paid (demo)"}
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold">Scan the UPI QR to pay</p>
                      {payment.qrImageUrl && (
                        <Image
                          src={payment.qrImageUrl}
                          alt="Razorpay UPI QR"
                          width={208}
                          height={208}
                          className="mx-auto mt-3 h-52 w-52 rounded-xl border border-border bg-white p-2"
                        />
                      )}
                      <p className="mt-3 text-xs text-muted-foreground">
                        Powered by Razorpay. The order updates automatically when payment clears.
                      </p>
                    </>
                  )}
                </div>
              )}
            </>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <Button asChild variant="outline">
              <a href={`/api/orders/${order.id}/receipt${token ? `?token=${encodeURIComponent(token)}` : ""}`} target="_blank" rel="noreferrer">
                <Printer className="h-4 w-4" /> PDF receipt
              </a>
            </Button>
            <Button asChild variant="outline">
              <Link href="/m">
                <UtensilsCrossed className="h-4 w-4" /> Order more
              </Link>
            </Button>
          </div>
          {order.notes && (
            <p className="rounded-xl bg-forest-50 p-3 text-xs leading-relaxed text-forest-800">
              <strong>Kitchen note:</strong> {order.notes}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

type PaymentPayload = {
  mode: "demo" | "live";
  provider: "DEMO" | "RAZORPAY";
  paymentId: string;
  amount: number;
  currency: string;
  upiString?: string;
  qrDataUrl?: string;
  qrImageUrl?: string;
  expiresInSeconds: number;
};
