"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  BadgePercent,
  BarChart3,
  ChefHat,
  ImagePlus,
  LayoutGrid,
  MessageSquareHeart,
  ReceiptText,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StaffLogoutButton } from "@/components/staff-logout-button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/client-api";
import { formatINR, formatDateTime, timeAgo } from "@/lib/utils";
import type { CategoryDTO, DiningTableDTO, MenuItemDTO, ReviewDTO, OrderDTO } from "@/lib/types";

type Analytics = {
  generatedAt: string;
  range: { key: string; label: string };
  sales: number;
  orders: number;
  averageOrderValue: number;
  salesChangePercent: number | null;
  activeOrders: number;
  unpaidTotal: number;
  pendingApprovals: number;
  salesSeries: { label: string; sales: number; orders: number }[];
  topItems: { name: string; quantity: number; revenue: number }[];
  paymentMix: { orderType: string; orders: number; sales: number }[];
  lowStock: { id: string; name: string; stockCount: number; threshold: number; isAvailable: boolean }[];
  recentOrders: OrderDTO[];
  thresholds: { lowStock: number };
};

type Approval = {
  id: string;
  orderId: string;
  type: string;
  payload: { type: string; value: number; reason: string };
  status: string;
  expiresAt: string;
  orderNumber?: number;
  orderTotal?: number;
  tableName?: string | null;
  requestedByName?: string;
};

type Logs = {
  discounts: {
    id: string; orderNumber: number; tableName: string | null; staffName: string;
    type: string; value: number; discountAmount: number; percent: number; reason: string;
    ownerPinOverride: boolean; createdAt: string;
  }[];
  voids: {
    id: string; orderNumber: number; tableName: string | null; staffName: string;
    amount: number; reason: string; createdAt: string;
  }[];
  automation: {
    id: string; event: string; payload: Record<string, unknown>; status: string;
    attempts: number; lastError: string | null; deliveredAt: string | null; createdAt: string;
  }[];
};

export function OwnerDashboard({ staffName }: { staffName: string }) {
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [range, setRange] = useState<"today" | "7d" | "30d">("7d");
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [tables, setTables] = useState<DiningTableDTO[]>([]);
  const [reviews, setReviews] = useState<ReviewDTO[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [logs, setLogs] = useState<Logs | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingItem, setEditingItem] = useState<MenuItemDTO | "new" | null>(null);

  const refreshAnalytics = useCallback(async () => {
    try {
      setAnalytics(await apiFetch<Analytics>(`/api/analytics/dashboard?range=${range}`));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load analytics");
    }
  }, [range]);

  const refreshMenu = useCallback(async () => {
    try {
      const data = await apiFetch<{ categories: CategoryDTO[] }>("/api/menu/categories");
      setCategories(data.categories);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the menu");
    }
  }, []);

  const refreshTables = useCallback(async () => {
    try {
      const data = await apiFetch<{ tables: DiningTableDTO[] }>("/api/tables");
      setTables(data.tables);
    } catch {
      // tables are secondary; don't block the rest
    }
  }, []);

  const refreshReviews = useCallback(async () => {
    try {
      const data = await apiFetch<{ reviews: ReviewDTO[] }>("/api/reviews?scope=all");
      setReviews(data.reviews);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load reviews");
    }
  }, []);

  const refreshApprovals = useCallback(async () => {
    try {
      const data = await apiFetch<{ approvals: Approval[] }>("/api/approvals?status=PENDING");
      setApprovals(data.approvals);
    } catch {
      // non-blocking
    }
  }, []);

  const refreshLogs = useCallback(async () => {
    try {
      setLogs(await apiFetch<Logs>("/api/logs"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load audit logs");
    }
  }, []);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      await Promise.all([
        refreshAnalytics(),
        refreshMenu(),
        refreshTables(),
        refreshReviews(),
        refreshApprovals(),
        refreshLogs(),
      ]);
      setLoading(false);
    })();
  }, [refreshAnalytics, refreshMenu, refreshTables, refreshReviews, refreshApprovals, refreshLogs]);

  return (
    <main className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary text-cream">
              <BarChart3 className="h-5.5 w-5.5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold leading-tight">Owner dashboard</h1>
              <p className="text-xs text-muted-foreground">
                {staffName} · Spice Route Kitchen · {analytics ? `${analytics.orders} paid orders ${analytics.range.label.toLowerCase()}` : "loading…"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StaffLogoutButton />
            <div className="hidden rounded-xl bg-muted/70 p-1 sm:flex">
              {(["today", "7d", "30d"] as const).map((option) => (
                <button
                  key={option}
                  onClick={() => setRange(option)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                    range === option ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                  }`}
                >
                  {option === "today" ? "Today" : option === "7d" ? "7 days" : "30 days"}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={() => { void refreshAnalytics(); void refreshMenu(); }} aria-label="Refresh">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview"><LayoutGrid className="h-3.5 w-3.5" /> Overview</TabsTrigger>
            <TabsTrigger value="menu"><UtensilsCrossed className="h-3.5 w-3.5" /> Menu</TabsTrigger>
            <TabsTrigger value="tables"><ChefHat className="h-3.5 w-3.5" /> Tables</TabsTrigger>
            <TabsTrigger value="reviews"><MessageSquareHeart className="h-3.5 w-3.5" /> Reviews</TabsTrigger>
            <TabsTrigger value="approvals"><BadgePercent className="h-3.5 w-3.5" /> Approvals
              {approvals.length > 0 && (
                <span className="ml-1 rounded-full bg-ember-500 px-1.5 text-[10px] font-bold text-white">{approvals.length}</span>
              )}
            </TabsTrigger>
            <TabsTrigger value="logs"><ReceiptText className="h-3.5 w-3.5" /> Logs</TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            {analytics && <Overview analytics={analytics} />}
          </TabsContent>

          <TabsContent value="menu">
            <MenuTab
              categories={categories}
              onEdit={(item) => setEditingItem(item)}
              onRefresh={refreshMenu}
            />
          </TabsContent>

          <TabsContent value="tables">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {tables.map((table) => (
                <article key={table.id} className="rounded-2xl border border-border bg-card p-4 shadow-card">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">{table.name}</p>
                    <Badge variant={table.status === "OCCUPIED" ? "accent" : "success"}>
                      {table.status === "OCCUPIED" ? "Occupied" : "Free"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">seats {table.capacity}</p>
                  {table.pin && (
                    <p className="mt-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-center text-[11px] text-muted-foreground">
                      PIN <span className="font-bold tracking-widest text-foreground">{table.pin}</span>
                    </p>
                  )}
                </article>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="reviews">
            <ReviewsTab reviews={reviews} onRefresh={refreshReviews} />
          </TabsContent>

          <TabsContent value="approvals">
            <ApprovalsTab approvals={approvals} onRefresh={refreshApprovals} />
          </TabsContent>

          <TabsContent value="logs">
            <LogsTab logs={logs} />
          </TabsContent>
        </Tabs>
      </div>

      {editingItem && (
        <MenuItemDialog
          item={editingItem === "new" ? null : editingItem}
          categories={categories}
          onClose={() => setEditingItem(null)}
          onSaved={() => {
            setEditingItem(null);
            void refreshMenu();
          }}
        />
      )}
    </main>
  );
}

function Overview({ analytics }: { analytics: Analytics }) {
  const cards = [
    { label: "Sales", value: formatINR(analytics.sales), sub: analytics.salesChangePercent !== null ? `${analytics.salesChangePercent >= 0 ? "▲" : "▼"} ${Math.abs(analytics.salesChangePercent)}% vs previous period` : "no prior data" },
    { label: "Paid orders", value: String(analytics.orders), sub: `avg ${formatINR(analytics.averageOrderValue)} per order` },
    { label: "Active tickets", value: String(analytics.activeOrders), sub: `${formatINR(analytics.unpaidTotal)} unpaid` },
    { label: "Pending approvals", value: String(analytics.pendingApprovals), sub: "owner decisions needed" },
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <article key={card.label} className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <p className="text-xs font-semibold text-muted-foreground">{card.label}</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums">{card.value}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{card.sub}</p>
          </article>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <article className="rounded-2xl border border-border bg-card p-5 shadow-card">
          <h3 className="text-sm font-semibold">Sales trend · {analytics.range.label}</h3>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.salesSeries} margin={{ left: -12, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e0d4" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`} />
                <Tooltip
                  formatter={(value: number | string, name: string) =>
                    name === "sales" ? [formatINR(Number(value)), "Sales"] : [String(value), "Orders"]
                  }
                  contentStyle={{ borderRadius: 12, border: "1px solid #e5e0d4", fontSize: 12 }}
                />
                <Bar dataKey="sales" fill="#3a6654" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        <div className="space-y-4">
          <article className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <h3 className="text-sm font-semibold">Top dishes</h3>
            <ul className="mt-3 space-y-2.5">
              {analytics.topItems.slice(0, 5).map((item, index) => (
                <li key={item.name} className="flex items-center gap-3 text-sm">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-forest-50 text-[11px] font-bold text-forest-700">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className="text-[11px] text-muted-foreground">{item.quantity} sold</p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums">{formatINR(item.revenue)}</span>
                </li>
              ))}
              {analytics.topItems.length === 0 && (
                <p className="text-sm text-muted-foreground">No paid orders in this range yet.</p>
              )}
            </ul>
          </article>

          <article className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="h-4 w-4 text-ember-500" /> Low stock
            </h3>
            {analytics.lowStock.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Everything is well stocked.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {analytics.lowStock.map((item) => (
                  <li key={item.id} className="flex items-center justify-between text-sm">
                    <span className="font-medium">{item.name}</span>
                    <Badge variant={item.stockCount === 0 ? "danger" : "warning"}>
                      {item.stockCount} left
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </div>
      </div>

      <article className="rounded-2xl border border-border bg-card p-5 shadow-card">
        <h3 className="text-sm font-semibold">Recent orders</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="pb-2 pr-3">Order</th>
                <th className="pb-2 pr-3">Table</th>
                <th className="pb-2 pr-3">Status</th>
                <th className="pb-2 pr-3">Payment</th>
                <th className="pb-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {analytics.recentOrders.map((order) => (
                <tr key={order.id} className="border-b border-border/60 last:border-0">
                  <td className="py-2.5 pr-3 font-semibold">#{order.orderNumber}</td>
                  <td className="py-2.5 pr-3 text-muted-foreground">{order.table?.name ?? order.orderType.replace("_", "-").toLowerCase()}</td>
                  <td className="py-2.5 pr-3"><Badge variant={order.status === "PAID" ? "success" : order.status === "CANCELLED" ? "danger" : "secondary"}>{order.status.replace("_", " ").toLowerCase()}</Badge></td>
                  <td className="py-2.5 pr-3 text-muted-foreground">{order.paymentStatus.toLowerCase()}</td>
                  <td className="py-2.5 text-right font-semibold tabular-nums">{formatINR(order.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </div>
  );
}

function MenuTab({
  categories,
  onEdit,
  onRefresh,
}: {
  categories: CategoryDTO[];
  onEdit: (item: MenuItemDTO | "new") => void;
  onRefresh: () => void;
}) {
  const [newCategoryName, setNewCategoryName] = useState("");

  async function addCategory(event: React.FormEvent) {
    event.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      await apiFetch("/api/menu/categories", {
        method: "POST",
        body: JSON.stringify({ name: newCategoryName.trim() }),
      });
      setNewCategoryName("");
      toast.success("Category added");
      onRefresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add the category");
    }
  }

  async function toggleAvailability(item: MenuItemDTO) {
    try {
      await apiFetch(`/api/menu/items/${item.id}/stock`, {
        method: "PATCH",
        body: JSON.stringify({ isAvailable: !item.isAvailable }),
      });
      toast.success(`${item.name} ${item.isAvailable ? "hidden from" : "back on"} the menu`);
      onRefresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update availability");
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={addCategory} className="flex gap-2">
        <Input
          placeholder="New category name (e.g. Starters)"
          value={newCategoryName}
          onChange={(e) => setNewCategoryName(e.target.value)}
          className="max-w-xs"
        />
        <Button type="submit" variant="outline">Add category</Button>
      </form>

      {categories.map((category) => (
        <section key={category.id} className="rounded-2xl border border-border bg-card shadow-card">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold">{category.name}</h3>
              <p className="text-[11px] text-muted-foreground">{category.menuItems?.length ?? 0} dishes</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => onEdit("new")}>
              <ImagePlus className="h-3.5 w-3.5" /> Add dish
            </Button>
          </div>
          <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {(category.menuItems ?? []).map((item) => (
              <article key={item.id} className="flex gap-3 rounded-xl border border-border/70 bg-background/50 p-3">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-sand">
                  {item.imageUrl ? (
                    <Image src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" width={64} height={64} />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-muted-foreground">
                      <UtensilsCrossed className="h-5 w-5 opacity-40" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{item.name}</p>
                  <p className="text-[11px] text-muted-foreground">{formatINR(item.price)} · stock {item.stockCount}</p>
                  <div className="mt-1.5 flex gap-1.5">
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => onEdit(item)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => void toggleAvailability(item)}>
                      {item.isAvailable ? "Hide" : "Show"}
                    </Button>
                  </div>
                </div>
                {!item.isAvailable && <Badge variant="muted">Hidden</Badge>}
              </article>
            ))}
            {(category.menuItems ?? []).length === 0 && (
              <p className="col-span-full py-4 text-center text-sm text-muted-foreground">
                No dishes in this category yet. Add the first one.
              </p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function MenuItemDialog({
  item,
  categories,
  onClose,
  onSaved,
}: {
  item: MenuItemDTO | null;
  categories: CategoryDTO[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? categories[0]?.id ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [price, setPrice] = useState(item ? String(item.price) : "");
  const [stockCount, setStockCount] = useState(item ? String(item.stockCount) : "10");
  const [isVegetarian, setIsVegetarian] = useState(item?.isVegetarian ?? true);
  const [tags, setTags] = useState(item?.tags.join(", ") ?? "");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(item?.imageUrl ?? null);
  const [busy, setBusy] = useState(false);

  function onFileChange(file: File | null) {
    setImageFile(file);
    if (file) setImagePreview(URL.createObjectURL(file));
  }

  async function save() {
    if (!name.trim() || !categoryId || !price || Number(price) <= 0) {
      toast.error("Name, category and a positive price are required");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("name", name.trim());
      form.append("categoryId", categoryId);
      form.append("description", description);
      form.append("price", price);
      form.append("stockCount", stockCount || "0");
      form.append("isVegetarian", String(isVegetarian));
      form.append("tags", tags);
      if (imageFile) form.append("image", imageFile);
      const url = item ? `/api/menu/items/${item.id}` : "/api/menu/items";
      await apiFetch(url, { method: item ? "PATCH" : "POST", body: form });
      toast.success(item ? "Dish updated — image compressed to WebP" : "Dish added to the menu");
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the dish");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UtensilsCrossed className="h-5 w-5 text-forest-700" />
            {item ? "Edit dish" : "Add dish"}
          </DialogTitle>
          <DialogDescription>
            Uploaded photos are auto-compressed to ~80–150KB WebP (max 800px wide) for the customer menu.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="dish-image">Photo (optional)</Label>
            <label className="flex cursor-pointer items-center gap-4 rounded-xl border border-dashed border-border bg-muted/40 p-3 transition-colors hover:border-forest-300">
              <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg bg-sand">
                {imagePreview ? (
                  <Image src={imagePreview} alt="Preview" width={112} height={80} className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center text-muted-foreground">
                    <ImagePlus className="h-6 w-6 opacity-50" />
                  </div>
                )}
              </div>
              <div className="text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">Click to upload</p>
                <p className="mt-0.5">JPG, PNG or WebP — resized to 800px and converted to WebP automatically.</p>
              </div>
              <input
                id="dish-image"
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dish-name">Name</Label>
              <Input id="dish-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Butter Chicken" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dish-category">Category</Label>
              <Select id="dish-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="dish-description">Description</Label>
            <Textarea id="dish-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short, appetising description…" />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="dish-price">Price (₹)</Label>
              <Input id="dish-price" type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="420" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dish-stock">Stock count</Label>
              <Input id="dish-stock" type="number" min={0} value={stockCount} onChange={(e) => setStockCount(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dish-tags">Tags (comma separated)</Label>
              <Input id="dish-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Bestseller, Spicy" />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isVegetarian}
              onChange={(e) => setIsVegetarian(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-forest-700"
            />
            Vegetarian
          </label>

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={() => void save()} disabled={busy}>
              <Save className="h-4 w-4" /> {busy ? "Saving…" : item ? "Save changes" : "Add dish"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReviewsTab({ reviews, onRefresh }: { reviews: ReviewDTO[]; onRefresh: () => void }) {
  const [actionNote, setActionNote] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  async function markAction(review: ReviewDTO) {
    setBusyId(review.id);
    try {
      await apiFetch(`/api/reviews/${review.id}/action`, {
        method: "PATCH",
        body: JSON.stringify({ actionNote: actionNote[review.id] ?? "" }),
      });
      toast.success("Recovery action recorded");
      onRefresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record the action");
    } finally {
      setBusyId(null);
    }
  }

  if (reviews.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
        No reviews yet. Ratings of 1–3 stars arrive privately for recovery.
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {reviews.map((review) => (
        <article key={review.id} className="rounded-2xl border border-border bg-card p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <span key={i} className={i < review.rating ? "text-ember-500" : "text-border"}>★</span>
                ))}
                <Badge variant={review.isPrivate ? "warning" : "success"} className="ml-2">
                  {review.isPrivate ? "Private recovery" : "Public"}
                </Badge>
              </div>
              <p className="mt-2 text-sm leading-relaxed">
                {review.comment ?? <span className="text-muted-foreground italic">No comment left.</span>}
              </p>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {review.tableName ?? review.customerName ?? "Guest"} · order #{review.orderNumber} · {timeAgo(review.createdAt)}
              </p>
            </div>
            {review.isPrivate && (
              <div className="w-full max-w-xs space-y-2">
                <Input
                  placeholder="What did you do about it?"
                  value={actionNote[review.id] ?? ""}
                  onChange={(e) => setActionNote((prev) => ({ ...prev, [review.id]: e.target.value }))}
                />
                <Button
                  size="sm"
                  className="w-full"
                  onClick={() => void markAction(review)}
                  disabled={busyId === review.id || Boolean(review.actionTakenAt)}
                >
                  {review.actionTakenAt ? (
                    <>
                      <Sparkles className="h-3.5 w-3.5" /> Action recorded {review.actionTakenAt ? formatDateTime(review.actionTakenAt) : ""}
                    </>
                  ) : busyId === review.id ? (
                    "Recording…"
                  ) : (
                    "Mark action taken"
                  )}
                </Button>
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

function ApprovalsTab({ approvals, onRefresh }: { approvals: Approval[]; onRefresh: () => void }) {
  const [busyId, setBusyId] = useState<string | null>(null);

  async function decide(approval: Approval, decision: "APPROVED" | "REJECTED") {
    setBusyId(approval.id);
    try {
      await apiFetch(`/api/approvals/${approval.id}`, {
        method: "PATCH",
        body: JSON.stringify({ decision }),
      });
      toast.success(decision === "APPROVED" ? "Discount approved" : "Discount rejected");
      onRefresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record the decision");
    } finally {
      setBusyId(null);
    }
  }

  if (approvals.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
        No pending discount approvals. Managers can apply ≤15% directly.
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {approvals.map((approval) => {
        const payload = approval.payload ?? { type: "PERCENT", value: 0, reason: "" };
        return (
          <article key={approval.id} className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">
                  {payload.type === "PERCENT" ? `${payload.value}% off` : `${formatINR(payload.value)} off`} · order #{approval.orderNumber}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Requested by {approval.requestedByName ?? "manager"} · {formatDateTime(approval.expiresAt)} deadline
                </p>
                {payload.reason && (
                  <p className="mt-2 rounded-lg bg-muted/60 px-3 py-1.5 text-[13px]">“{payload.reason}”</p>
                )}
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void decide(approval, "APPROVED")} disabled={busyId === approval.id}>
                  Approve
                </Button>
                <Button size="sm" variant="outline" onClick={() => void decide(approval, "REJECTED")} disabled={busyId === approval.id}>
                  Reject
                </Button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function LogsTab({ logs }: { logs: Logs | null }) {
  if (!logs) {
    return <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">Loading audit logs…</div>;
  }
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <BadgePercent className="h-4 w-4 text-forest-700" /> Discounts (owner-only)
        </h3>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5">Order</th>
                <th className="px-4 py-2.5">Staff</th>
                <th className="px-4 py-2.5">Discount</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5">When</th>
              </tr>
            </thead>
            <tbody>
              {logs.discounts.map((log) => (
                <tr key={log.id} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-2.5 font-semibold">#{log.orderNumber}{log.tableName ? ` · ${log.tableName}` : ""}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{log.staffName}</td>
                  <td className="px-4 py-2.5">
                    {log.type === "PERCENT" ? `${log.value}%` : formatINR(log.value)} → {formatINR(log.discountAmount)}
                    {log.ownerPinOverride && <Badge variant="accent" className="ml-1.5">owner PIN</Badge>}
                  </td>
                  <td className="px-4 py-2.5 max-w-[220px] truncate text-muted-foreground">{log.reason}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{timeAgo(log.createdAt)}</td>
                </tr>
              ))}
              {logs.discounts.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No discounts logged yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Trash2 className="h-4 w-4 text-forest-700" /> Voids (owner-only)
        </h3>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-card">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5">Order</th>
                <th className="px-4 py-2.5">Staff</th>
                <th className="px-4 py-2.5">Amount</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5">When</th>
              </tr>
            </thead>
            <tbody>
              {logs.voids.map((log) => (
                <tr key={log.id} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-2.5 font-semibold">#{log.orderNumber}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{log.staffName}</td>
                  <td className="px-4 py-2.5">{formatINR(log.amount)}</td>
                  <td className="px-4 py-2.5 max-w-[240px] truncate text-muted-foreground">{log.reason}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{timeAgo(log.createdAt)}</td>
                </tr>
              ))}
              {logs.voids.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No voids logged yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Settings className="h-4 w-4 text-forest-700" /> Automation deliveries
        </h3>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5">Event</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Attempts</th>
                <th className="px-4 py-2.5">Last error</th>
                <th className="px-4 py-2.5">When</th>
              </tr>
            </thead>
            <tbody>
              {logs.automation.map((delivery) => (
                <tr key={delivery.id} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-2.5 font-medium">{delivery.event.replace(".", " · ")}</td>
                  <td className="px-4 py-2.5">
                    <Badge variant={delivery.status === "DELIVERED" ? "success" : delivery.status === "FAILED" ? "danger" : delivery.status === "SKIPPED" ? "muted" : "warning"}>
                      {delivery.status.toLowerCase()}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{delivery.attempts}</td>
                  <td className="px-4 py-2.5 max-w-[220px] truncate text-muted-foreground">{delivery.lastError ?? "—"}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{timeAgo(delivery.createdAt)}</td>
                </tr>
              ))}
              {logs.automation.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No webhook deliveries yet. Configure N8N_WEBHOOK_BASE_URL to activate.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
