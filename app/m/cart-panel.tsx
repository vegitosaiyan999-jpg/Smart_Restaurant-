"use client";

import { useState } from "react";
import {
  BellRing,
  CreditCard,
  Minus,
  Plus,
  ScanLine,
  ShoppingBag,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/client-api";
import { formatINR } from "@/lib/utils";
import type { PublicRestaurantDTO } from "@/lib/types";
import { useCartStore } from "@/stores/cart-store";
import { VerificationPanel } from "./verification-panel";
import { OrderSuccess } from "./order-success";

type VerificationResult = {
  verified: boolean;
  method: "LOCATION" | "PIN";
  verificationToken: string;
};

type PlacedOrder = {
  order: { id: string; orderNumber: number; total: number; status: string; table: { id: string; name: string } | null; items: { name: string; quantity: number; lineTotal: number }[] };
  trackingToken: string;
};

export function CartPanel({
  slug,
  restaurant,
  onClose,
}: {
  slug: string;
  restaurant: PublicRestaurantDTO | null;
  onClose: () => void;
}) {
  const store = useCartStore();
  const [step, setStep] = useState<"cart" | "verify" | "details" | "success">("cart");
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  const [verification, setVerification] = useState<VerificationResult | null>(
    store.verificationToken && store.verificationMethod
      ? { verified: true, method: store.verificationMethod, verificationToken: store.verificationToken }
      : null,
  );

  if (!restaurant) {
    return (
      <div className="flex h-full flex-col p-6">
        <h2 className="text-lg font-semibold">Your order</h2>
        <p className="mt-2 text-sm text-muted-foreground">Loading the menu…</p>
      </div>
    );
  }

  const subtotal = store.lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const delivery = store.orderType === "DELIVERY" && store.lines.length
    ? (restaurant.settings.freeDeliveryThreshold && subtotal >= restaurant.settings.freeDeliveryThreshold
        ? 0
        : restaurant.settings.deliveryCharge)
    : 0;
  const estimatedTax = (subtotal * restaurant.settings.taxRatePercent) / 100;
  const estimatedTotal = subtotal + delivery + estimatedTax;

  function verifyForOrder() {
    if (store.orderType !== "DINE_IN") return;
    if (!store.tableId) {
      toast.error("Choose your table first");
      return;
    }
    setStep("verify");
  }

  function handleVerified(result: VerificationResult) {
    setVerification(result);
    useCartStore.getState().setVerification(result.verificationToken, result.method);
    setStep("details");
    toast.success(`Table verified with ${result.method.toLowerCase()}`);
  }

  async function placeOrder() {
    if (store.lines.length === 0) {
      toast.error("Your cart is empty");
      return;
    }
    setPlacing(true);
    try {
      const response = await apiFetch<PlacedOrder>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          slug,
          orderType: store.orderType,
          tableId: store.orderType === "DINE_IN" ? store.tableId : null,
          verificationToken: store.orderType === "DINE_IN" ? store.verificationToken : null,
          phone: store.phone || null,
          customerName: store.customerName || null,
          address: store.orderType === "DELIVERY" ? store.address : null,
          notes: store.notes || null,
          items: store.lines.map((line) => ({
            menuItemId: line.menuItemId,
            quantity: line.quantity,
          })),
        }),
      });
      setPlaced(response);
      setStep("success");
      toast.success(`Order #${response.order.orderNumber} sent to the kitchen!`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not place the order");
    } finally {
      setPlacing(false);
    }
  }

  if (step === "success" && placed) {
    return (
      <OrderSuccess
        order={placed.order}
        trackingToken={placed.trackingToken}
        onDone={() => {
          useCartStore.getState().clear();
          onClose();
          setStep("cart");
          setPlaced(null);
        }}
      />
    );
  }

  if (step === "verify") {
    return (
      <VerificationPanel
        slug={slug}
        tableId={store.tableId ?? ""}
        restaurant={restaurant}
        onVerified={handleVerified}
        onBack={() => setStep("cart")}
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-6 pb-4 pt-5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ShoppingBag className="h-4.5 w-4.5 text-forest-700" /> Your order
          </h2>
          {store.lines.length > 0 && (
            <Button variant="ghost" size="sm" onClick={store.clear} className="text-muted-foreground">
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </Button>
          )}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Prices are recalculated by the server at checkout — no tampering possible.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        {store.lines.length === 0 ? (
          <div className="grid place-items-center py-16 text-center">
            <ShoppingBag className="h-10 w-10 text-muted-foreground/40" />
            <p className="mt-3 text-sm font-medium">Your cart is empty</p>
            <p className="mt-1 max-w-[220px] text-xs text-muted-foreground">
              Add dishes from the menu and they&apos;ll appear here.
            </p>
          </div>
        ) : (
          <ul className="space-y-4">
            {store.lines.map((line) => (
              <li key={line.menuItemId} className="flex items-center gap-3">
                <div className="flex-1">
                  <p className="text-sm font-semibold leading-snug">{line.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{formatINR(line.price)} each</p>
                </div>
                <div className="flex items-center gap-1 rounded-full border border-border bg-card p-0.5">
                  <Button variant="ghost" size="iconSm" className="rounded-full h-7 w-7" onClick={() => useCartStore.getState().setQuantity(line.menuItemId, line.quantity - 1)} aria-label={`Remove one ${line.name}`}>
                    <Minus className="h-3 w-3" />
                  </Button>
                  <span className="w-5 text-center text-xs font-bold tabular-nums">{line.quantity}</span>
                  <Button variant="ghost" size="iconSm" className="rounded-full h-7 w-7" onClick={() => useCartStore.getState().setQuantity(line.menuItemId, line.quantity + 1)} aria-label={`Add one ${line.name}`}>
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
                <span className="w-16 text-right text-sm font-semibold tabular-nums">
                  {formatINR(line.price * line.quantity)}
                </span>
              </li>
            ))}
          </ul>
        )}

        {store.lines.length > 0 && (
          <div className="mt-6 space-y-4 border-t border-border pt-5">
            <div className="space-y-2">
              <Label>Order type</Label>
              <Select
                value={store.orderType}
                data-testid="order-type-select"
                onChange={(e) => useCartStore.getState().setOrderType(e.target.value as typeof store.orderType)}
              >
                <option value="DINE_IN">Dine-in (table service)</option>
                <option value="TAKEAWAY">Takeaway</option>
                <option value="DELIVERY">Delivery</option>
              </Select>
            </div>

            {store.orderType === "DINE_IN" && (
              <div className="space-y-2">
                <Label htmlFor="table-select">Your table</Label>
                <Select
                  id="table-select"
                  value={store.tableId ?? ""}
                  onChange={(e) => {
                    useCartStore.getState().setTable(e.target.value || null);
                    useCartStore.getState().setVerification(null, null);
                    setVerification(null);
                  }}
                >
                  <option value="" disabled>
                    Choose a table from your QR card…
                  </option>
                  {restaurant.tables.map((table) => (
                    <option key={table.id} value={table.id}>
                      {table.name} · seats {table.capacity}
                    </option>
                  ))}
                </Select>
                {store.tableId && (
                  <button
                    onClick={verifyForOrder}
                    className="flex w-full items-center justify-between rounded-xl border border-dashed border-forest-300 bg-forest-50/60 p-3 text-left transition-colors hover:bg-forest-50"
                  >
                    <span className="flex items-center gap-2 text-sm font-medium text-forest-800">
                      <ScanLine className="h-4 w-4" />
                      {verification
                        ? `Verified with ${verification.method.toLowerCase()}`
                        : "Verify table (location or PIN)"}
                    </span>
                    {verification ? (
                      <Badge variant="success">
                        <Sparkles className="h-3 w-3" /> Ready
                      </Badge>
                    ) : (
                      <Badge variant="warning">Required</Badge>
                    )}
                  </button>
                )}
              </div>
            )}

            {(store.orderType === "TAKEAWAY" || store.orderType === "DELIVERY") && (
              <div className="space-y-2">
                <Label htmlFor="phone">
                  Mobile number {store.orderType === "DELIVERY" ? "(required)" : "(recommended)"}
                </Label>
                <Input
                  id="phone"
                  inputMode="tel"
                  placeholder="98765 43210"
                  value={store.phone}
                  onChange={(e) => useCartStore.getState().setCustomer("phone", e.target.value)}
                />
              </div>
            )}

            {store.orderType === "DELIVERY" && (
              <div className="space-y-2">
                <Label htmlFor="address">Delivery address</Label>
                <Textarea
                  id="address"
                  placeholder="Flat, building, street, landmark…"
                  value={store.address}
                  onChange={(e) => useCartStore.getState().setCustomer("address", e.target.value)}
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="notes">Kitchen notes (optional)</Label>
              <Textarea
                id="notes"
                placeholder="Less chilli, no onion, extra napkins…"
                value={store.notes}
                onChange={(e) => useCartStore.getState().setCustomer("notes", e.target.value)}
              />
            </div>

            <div className="rounded-xl bg-muted/60 p-4 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{formatINR(subtotal)}</span>
              </div>
              <div className="mt-1.5 flex justify-between text-muted-foreground">
                <span>Tax ({restaurant.settings.taxRatePercent}%)</span>
                <span>{formatINR(estimatedTax)}</span>
              </div>
              {store.orderType === "DELIVERY" && (
                <div className="mt-1.5 flex justify-between text-muted-foreground">
                  <span>Delivery</span>
                  <span>{delivery === 0 ? "Free" : formatINR(delivery)}</span>
                </div>
              )}
              <div className="mt-2 flex justify-between border-t border-border pt-2 font-semibold">
                <span>Estimated total</span>
                <span>{formatINR(estimatedTotal)}</span>
              </div>
              <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
                <BellRing className="mt-0.5 h-3 w-3 shrink-0" />
                Server-side quote. The final bill is recalculated when the order is placed.
              </p>
            </div>
          </div>
        )}
      </div>

      {store.lines.length > 0 && (
        <div className="border-t border-border px-6 py-4">
          <Button className="w-full" size="lg" disabled={placing} onClick={placeOrder} data-testid="place-order">
            {placing ? (
              "Sending to the kitchen…"
            ) : (
              <>
                <CreditCard className="h-4 w-4" /> Place order · {formatINR(estimatedTotal)}
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
