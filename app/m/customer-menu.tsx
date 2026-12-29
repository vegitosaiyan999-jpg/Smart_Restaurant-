"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  CheckCircle2,
  Leaf,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/client-api";
import { formatINR } from "@/lib/utils";
import type { PublicRestaurantDTO } from "@/lib/types";
import { useCartStore } from "@/stores/cart-store";
import { CartPanel } from "./cart-panel";

export function CustomerMenu({ slug }: { slug: string }) {
  const [restaurant, setRestaurant] = useState<PublicRestaurantDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [cartOpen, setCartOpen] = useState(false);
  const addItem = useCartStore((s) => s.addItem);
  const lines = useCartStore((s) => s.lines);

  useEffect(() => {
    let alive = true;
    apiFetch<{ restaurant: PublicRestaurantDTO }>(`/api/menu/${slug}`)
      .then((data) => {
        if (!alive) return;
        setRestaurant(data.restaurant);
        const firstCategory = data.restaurant.categories[0];
        if (firstCategory) setActiveCategory(firstCategory.name);
      })
      .catch((error) => {
        if (alive) setLoadError(error instanceof Error ? error.message : "Could not load the menu");
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  const categories = useMemo(() => restaurant?.categories ?? [], [restaurant]);
  const visibleCategories = useMemo(() => {
    const term = query.trim().toLowerCase();
    return categories.filter((category) => {
      if (activeCategory !== "all" && category.name !== activeCategory) return false;
      if (!term) return true;
      return (
        category.name.toLowerCase().includes(term) ||
        (category.menuItems ?? []).some(
          (item) =>
            item.name.toLowerCase().includes(term) ||
            item.description.toLowerCase().includes(term),
        )
      );
    });
  }, [categories, activeCategory, query]);

  const cartCount = lines.reduce((sum, line) => sum + line.quantity, 0);

  if (loadError) {
    return (
      <main className="grid min-h-dvh place-items-center px-5">
        <div className="max-w-sm text-center">
          <UtensilsCrossed className="mx-auto h-10 w-10 text-ember-500" />
          <h1 className="mt-4 text-xl font-semibold">Menu unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh pb-24">
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-cream">
                <UtensilsCrossed className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-[17px] font-semibold leading-tight">
                  {restaurant?.name ?? "Loading menu…"}
                </h1>
                <p className="text-xs text-muted-foreground">
                  {restaurant?.tagline ?? "Tap an item to add it to your order"}
                </p>
              </div>
            </div>
            <Button
              onClick={() => setCartOpen(true)}
              className="relative rounded-full"
              variant={cartCount > 0 ? "accent" : "outline"}
              size="sm"
              data-testid="open-cart"
            >
              <ShoppingBag className="h-4 w-4" />
              <span className="hidden sm:inline">Cart</span>
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-black/15 px-1.5 text-xs font-bold">
                {cartCount}
              </span>
            </Button>
          </div>
          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search dishes…"
                className="pl-9"
                aria-label="Search the menu"
              />
            </div>
            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
              <button
                onClick={() => setActiveCategory("all")}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeCategory === "all"
                    ? "bg-forest-900 text-cream"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                All
              </button>
              {categories.map((category) => (
                <button
                  key={category.id}
                  onClick={() => setActiveCategory(category.name)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeCategory === category.name
                      ? "bg-forest-900 text-cream"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {category.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
        {!restaurant && (
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-border bg-card p-4">
                <Skeleton className="mb-3 h-32 w-full rounded-xl" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-2 h-3 w-full" />
              </div>
            ))}
          </div>
        )}

        {restaurant &&
          visibleCategories.map((category) => (
            <section key={category.id} className="mb-10">
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">{category.name}</h2>
                  {category.description && (
                    <p className="mt-0.5 text-sm text-muted-foreground">{category.description}</p>
                  )}
                </div>
                <span className="text-xs text-muted-foreground">
                  {category.menuItems?.length ?? 0} dishes
                </span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {(category.menuItems ?? []).map((item) => {
                  const inCart = lines.find((line) => line.menuItemId === item.id);
                  return (
                    <article
                      key={item.id}
                      className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift"
                    >
                      <div className="relative aspect-[16/10] overflow-hidden bg-sand">
                        {item.imageUrl ? (
                          <Image
                            src={item.imageUrl}
                            alt={item.name}
                            width={800}
                            height={500}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-muted-foreground">
                            <UtensilsCrossed className="h-8 w-8 opacity-40" />
                          </div>
                        )}
                        <div className="absolute left-3 top-3 flex gap-1.5">
                          {item.isVegetarian && (
                            <Badge variant="success">
                              <Leaf className="h-3 w-3" /> Veg
                            </Badge>
                          )}
                          {item.tags.includes("Bestseller") && (
                            <Badge variant="accent">★ Bestseller</Badge>
                          )}
                        </div>
                        {item.stockCount <= (item.lowStockThreshold ?? 5) && (
                          <div className="absolute right-3 top-3">
                            <Badge variant="warning">Only {item.stockCount} left</Badge>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col p-4">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[15px] font-semibold leading-snug">{item.name}</h3>
                          <span className="whitespace-nowrap text-[15px] font-semibold text-forest-800">
                            {formatINR(item.price)}
                          </span>
                        </div>
                        <p className="text-pretty mt-1.5 flex-1 text-[13px] leading-relaxed text-muted-foreground">
                          {item.description}
                        </p>
                        <div className="mt-4 flex items-center justify-between">
                          {inCart ? (
                            <QuantityStepper
                              quantity={inCart.quantity}
                              onChange={(quantity) =>
                                quantity === 0
                                  ? useCartStore.getState().removeItem(item.id)
                                  : useCartStore.getState().setQuantity(item.id, quantity)
                              }
                            />
                          ) : (
                            <Button size="sm" onClick={() => addItem(item)} className="rounded-full">
                              <Plus className="h-3.5 w-3.5" /> Add
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-muted-foreground"
                            onClick={() => {
                              addItem(item);
                              toast.success(`${item.name} added`, {
                                icon: <CheckCircle2 className="h-4 w-4 text-forest-600" />,
                              });
                            }}
                          >
                            Quick add +
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}

        {restaurant && visibleCategories.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
            No dishes match “{query}”. Try another search or pick “All”.
          </div>
        )}

        {restaurant && (
          <footer className="mb-6 rounded-2xl border border-border bg-card p-5 text-sm leading-relaxed text-muted-foreground">
            <p className="font-semibold text-foreground">Good to know</p>
            <ul className="mt-2 space-y-1.5">
              <li className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-forest-600" />
                {restaurant.address}
              </li>
              <li>Tax ({restaurant.settings.taxRatePercent}%) and delivery charges are added by the server at checkout.</li>
              <li>WiFi: {restaurant.settings.wifiName ?? "ask staff"} — orders placed here sync to the kitchen instantly.</li>
            </ul>
          </footer>
        )}
      </div>

      {cartCount > 0 && (
        <button
          onClick={() => setCartOpen(true)}
          className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between rounded-2xl bg-forest-900 px-5 py-3.5 text-cream shadow-lift transition-transform hover:-translate-y-0.5"
        >
          <span className="text-sm font-semibold">
            {cartCount} {cartCount === 1 ? "item" : "items"} · view cart
          </span>
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <ShoppingBag className="h-4 w-4" /> Checkout
          </span>
        </button>
      )}

      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent className="max-w-full sm:max-w-md">
          <SheetTitle className="sr-only">Your order</SheetTitle>
          <CartPanel
            slug={slug}
            restaurant={restaurant}
            onClose={() => setCartOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </main>
  );
}

function QuantityStepper({
  quantity,
  onChange,
}: {
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  return (
    <div className="flex items-center gap-1 rounded-full border border-border bg-background p-1">
      <Button
        variant="ghost"
        size="iconSm"
        className="rounded-full"
        onClick={() => onChange(quantity - 1)}
        aria-label="Decrease quantity"
      >
        <Minus className="h-3.5 w-3.5" />
      </Button>
      <span className="w-6 text-center text-sm font-semibold tabular-nums">{quantity}</span>
      <Button
        variant="ghost"
        size="iconSm"
        className="rounded-full"
        onClick={() => onChange(quantity + 1)}
        aria-label="Increase quantity"
      >
        <Plus className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
