"use client";

import Link from "next/link";
import { CheckCircle2, MessageCircle, Printer, QrCode } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function OrderSuccess({
  order,
  trackingToken,
  onDone,
}: {
  order: {
    id: string;
    orderNumber: number;
    total: number;
    status: string;
    table: { id: string; name: string } | null;
    items: { name: string; quantity: number; lineTotal: number }[];
  };
  trackingToken: string;
  onDone: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-6 pb-4 pt-5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          <h2 className="text-lg font-semibold">Order placed</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          The kitchen has your ticket. Watch it move in real time.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Order</p>
              <p className="text-2xl font-semibold">#{order.orderNumber}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold text-muted-foreground">Total</p>
              <p className="text-2xl font-semibold tabular-nums">
                ₹{Number(order.total).toFixed(order.total % 1 === 0 ? 0 : 2)}
              </p>
            </div>
          </div>
          {order.table && (
            <p className="mt-3 inline-flex rounded-lg bg-forest-50 px-2.5 py-1 text-xs font-semibold text-forest-800">
              {order.table.name} · dine-in
            </p>
          )}
          <ul className="mt-4 space-y-1.5 border-t border-dashed border-border pt-3 text-sm">
            {order.items.map((item) => (
              <li key={item.name} className="flex justify-between">
                <span className="text-muted-foreground">
                  {item.quantity} × {item.name}
                </span>
                <span className="font-medium tabular-nums">₹{Number(item.lineTotal).toFixed(0)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge variant="warning">{order.status.replace("_", " ").toLowerCase()}</Badge>
            <Badge variant="secondary">kitchen notified</Badge>
          </div>
        </div>

        <div className="mt-4 grid gap-2.5">
          <Button asChild variant="outline" className="justify-start">
            <Link href={`/track/${order.id}?token=${trackingToken}`}>
              <QrCode className="h-4 w-4" /> Track this order live
            </Link>
          </Button>
          <Button asChild variant="outline" className="justify-start">
            <a href={`/api/orders/${order.id}/receipt?token=${trackingToken}`} target="_blank" rel="noreferrer">
              <Printer className="h-4 w-4" /> Download PDF receipt
            </a>
          </Button>
          <Button
            variant="ghost"
            className="justify-start text-muted-foreground"
            onClick={onDone}
          >
            <MessageCircle className="h-4 w-4" /> Start another order
          </Button>
        </div>
      </div>
    </div>
  );
}