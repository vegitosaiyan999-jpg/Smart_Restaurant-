"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BadgePercent,
  CalendarPlus,
  Eye,
  KeyRound,
  PauseCircle,
  Pencil,
  PlayCircle,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/utils";
import type { RestaurantAdminDTO } from "@/lib/super-admin";
import { superAdminFetch, SuperAdminApiError } from "@/lib/super-admin-client";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "expiring-soon", label: "Expiring Soon" },
  { key: "expired", label: "Expired" },
  { key: "suspended", label: "Suspended" },
  { key: "deleted", label: "Deleted / Archived" },
] as const;

const STATUS_META: Record<string, { label: string; variant: "success" | "warning" | "danger" | "secondary" | "muted" }> = {
  ACTIVE: { label: "Active", variant: "success" },
  EXPIRING_SOON: { label: "Expiring soon", variant: "warning" },
  EXPIRED: { label: "Expired", variant: "danger" },
  SUSPENDED: { label: "Suspended", variant: "secondary" },
  DELETED: { label: "Archived", variant: "muted" },
};

type StaffAccount = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
};

type Detail = {
  restaurant: RestaurantAdminDTO;
  staff: StaffAccount[];
  settings: Record<string, unknown> | null;
};

export default function RegisteredRestaurantsPage() {
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [restaurants, setRestaurants] = useState<RestaurantAdminDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editing, setEditing] = useState<RestaurantAdminDTO | null>(null);
  const [extending, setExtending] = useState<RestaurantAdminDTO | null>(null);
  const [deleting, setDeleting] = useState<RestaurantAdminDTO | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.set("filter", filter);
      if (search.trim()) params.set("search", search.trim());
      const data = await superAdminFetch<{ restaurants: RestaurantAdminDTO[] }>(
        `/api/super-admin/restaurants?${params.toString()}`,
      );
      setRestaurants(data.restaurants);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to load restaurants");
    } finally {
      setLoading(false);
    }
  }, [filter, search]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const openDetail = useCallback(async (restaurant: RestaurantAdminDTO) => {
    try {
      const data = await superAdminFetch<Detail>(
        `/api/super-admin/restaurants/${restaurant.id}`,
      );
      setDetail(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load details");
    }
  }, []);

  async function toggleStatus(restaurant: RestaurantAdminDTO) {
    const action = restaurant.status === "SUSPENDED" ? "activate" : "suspend";
    setBusy(true);
    try {
      const result = await superAdminFetch<{ message: string }>(
        `/api/super-admin/restaurants/${restaurant.id}/status`,
        { method: "PATCH", body: JSON.stringify({ action }) },
      );
      toast.success(result.message);
      setDetail(null);
      void load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      const result = await superAdminFetch<{ message: string }>(
        `/api/super-admin/restaurants/${deleting.id}`,
        { method: "DELETE" },
      );
      toast.success(result.message);
      setDeleting(null);
      setDetail(null);
      void load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Registered Restaurants</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every tenant on the platform, with contract state and quick actions.
          </p>
        </div>
        <Button asChild>
          <Link href="/super-admin/restaurants/new">Add New Restaurant</Link>
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                filter === f.key
                  ? "bg-forest-900 text-cream"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, owner, city…"
            className="pl-9"
            aria-label="Search restaurants"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      )}

      {loading && !restaurants ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-card">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Restaurant</th>
                <th className="px-4 py-3">Owner</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Registered</th>
                <th className="px-4 py-3">Contract</th>
                <th className="px-4 py-3">Days left</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(restaurants ?? []).map((r) => {
                const meta = STATUS_META[r.derivedStatus] ?? STATUS_META.ACTIVE!;
                return (
                  <tr key={r.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <button
                        onClick={() => void openDetail(r)}
                        className="text-left font-semibold hover:underline"
                      >
                        {r.name}
                      </button>
                      <p className="text-[11px] text-muted-foreground">/m/{r.slug}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{r.ownerName ?? "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{r.phone}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDateTime(r.createdAt)}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {r.contractStartDate?.slice(0, 10)} → {r.contractExpiryDate?.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {r.remainingDays === null ? "—" : r.remainingDays}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="iconSm" title="View details" onClick={() => void openDetail(r)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="iconSm" title="Edit" onClick={() => setEditing(r)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="iconSm" title="Extend contract" onClick={() => setExtending(r)}>
                          <CalendarPlus className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="iconSm" title="Manage credentials" asChild>
                          <Link href={`/super-admin/credentials?restaurant=${r.id}`}>
                            <KeyRound className="h-4 w-4" />
                          </Link>
                        </Button>
                        {r.status !== "DELETED" && (
                          <Button
                            variant="ghost"
                            size="iconSm"
                            title={r.status === "SUSPENDED" ? "Activate" : "Suspend"}
                            onClick={() => void toggleStatus(r)}
                          >
                            {r.status === "SUSPENDED" ? (
                              <PlayCircle className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <PauseCircle className="h-4 w-4 text-amber-600" />
                            )}
                          </Button>
                        )}
                        <Button variant="ghost" size="iconSm" title="Delete" onClick={() => setDeleting(r)}>
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {(restaurants ?? []).length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                    No restaurants match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <DetailDialog
          detail={detail}
          busy={busy}
          onClose={() => setDetail(null)}
          onEdit={() => { setEditing(detail.restaurant); setDetail(null); }}
          onExtend={() => { setExtending(detail.restaurant); setDetail(null); }}
          onToggleStatus={() => void toggleStatus(detail.restaurant)}
          onDelete={() => { setDeleting(detail.restaurant); setDetail(null); }}
        />
      )}

      {editing && (
        <EditDialog
          restaurant={editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void load(); }}
        />
      )}

      {extending && (
        <ExtendContractDialog
          restaurant={extending}
          busy={busy}
          onClose={() => setExtending(null)}
          onSaved={() => { setExtending(null); void load(); }}
        />
      )}

      {deleting && (
        <Dialog open onOpenChange={(open) => !open && setDeleting(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Trash2 className="h-5 w-5 text-red-600" /> Delete restaurant
              </DialogTitle>
              <DialogDescription>
                Archive <strong>{deleting.name}</strong>? Its dashboards, QR menu and ordering
                APIs stop immediately. Financial, order and audit records are preserved, and the
                QR URL is never reused by another restaurant.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Button>
              <Button variant="destructive" onClick={() => void confirmDelete()} disabled={busy}>
                {busy ? "Archiving…" : "Delete restaurant"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function DetailDialog({
  detail,
  busy,
  onClose,
  onEdit,
  onExtend,
  onToggleStatus,
  onDelete,
}: {
  detail: Detail;
  busy: boolean;
  onClose: () => void;
  onEdit: () => void;
  onExtend: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
}) {
  const { restaurant, staff } = detail;
  const meta = STATUS_META[restaurant.derivedStatus] ?? STATUS_META.ACTIVE!;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-2">
            <span>{restaurant.name}</span>
            <Badge variant={meta.variant}>{meta.label}</Badge>
          </DialogTitle>
          <DialogDescription>
            {restaurant.address}
            {restaurant.city ? `, ${restaurant.city}` : ""}
            {restaurant.state ? `, ${restaurant.state}` : ""} {restaurant.pincode ?? ""}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <div className="rounded-xl bg-muted/50 p-3 text-[13px]">
              <p className="font-semibold">Restaurant ID</p>
              <p className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">{restaurant.id}</p>
            </div>
            <div className="rounded-xl bg-muted/50 p-3 text-[13px]">
              <p className="font-semibold">Owner</p>
              <p className="mt-0.5">{restaurant.ownerName ?? "—"}</p>
              <p className="text-muted-foreground">{restaurant.phone} · {restaurant.email ?? "no email"}</p>
            </div>
            <div className="rounded-xl bg-muted/50 p-3 text-[13px]">
              <p className="font-semibold">Contract</p>
              <p className="mt-0.5">
                {restaurant.contractStartDate?.slice(0, 10) ?? "—"} → {restaurant.contractExpiryDate?.slice(0, 10) ?? "—"}
              </p>
              <p className="text-muted-foreground">
                {restaurant.remainingDays === null ? "No expiry set" : `${restaurant.remainingDays} days remaining`}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl bg-muted/50 p-3 text-[13px]">
              <p className="font-semibold">Public QR menu</p>
              <p className="mt-0.5 break-all text-muted-foreground">{restaurant.menuUrl}</p>
            </div>
            <div className="rounded-xl bg-muted/50 p-3 text-[13px]">
              <p className="font-semibold">Dashboard accounts</p>
              <ul className="mt-1.5 space-y-1">
                {staff.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{s.role}</span>
                    <span className="flex items-center gap-1.5">
                      <span className="truncate">{s.email}</span>
                      <Badge variant={s.isActive ? "success" : "muted"}>
                        {s.isActive ? "active" : "off"}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onEdit}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
          <Button variant="outline" size="sm" onClick={onExtend}>
            <CalendarPlus className="h-3.5 w-3.5" /> Extend contract
          </Button>
          {restaurant.status !== "DELETED" && (
            <Button variant="outline" size="sm" onClick={onToggleStatus} disabled={busy}>
              {restaurant.status === "SUSPENDED" ? (
                <><PlayCircle className="h-3.5 w-3.5" /> Activate</>
              ) : (
                <><PauseCircle className="h-3.5 w-3.5" /> Suspend</>
              )}
            </Button>
          )}
          <Button variant="destructive" size="sm" onClick={onDelete}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  restaurant,
  busy,
  onClose,
  onSaved,
}: {
  restaurant: RestaurantAdminDTO;
  busy: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: restaurant.name,
    ownerName: restaurant.ownerName ?? "",
    address: restaurant.address,
    city: restaurant.city ?? "",
    state: restaurant.state ?? "",
    pincode: restaurant.pincode ?? "",
    phone: restaurant.phone,
    email: restaurant.email ?? "",
  });

  async function save() {
    try {
      await superAdminFetch(`/api/super-admin/restaurants/${restaurant.id}`, {
        method: "PATCH",
        body: JSON.stringify(form),
      });
      toast.success("Restaurant updated");
      onSaved();
    } catch (error) {
      toast.error(error instanceof SuperAdminApiError ? error.message : "Update failed");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit restaurant</DialogTitle>
          <DialogDescription>Update the restaurant&apos;s contact and location details.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="edit-name">Name</Label>
            <Input id="edit-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-owner">Owner name</Label>
            <Input id="edit-owner" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-phone">Phone</Label>
            <Input id="edit-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="edit-address">Address</Label>
            <Input id="edit-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-city">City</Label>
            <Input id="edit-city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-state">State</Label>
            <Input id="edit-state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-pincode">PIN code</Label>
            <Input id="edit-pincode" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-email">Email</Label>
            <Input id="edit-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy}>Save changes</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ExtendContractDialog({
  restaurant,
  busy,
  onClose,
  onSaved,
}: {
  restaurant: RestaurantAdminDTO;
  busy: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [startDate, setStartDate] = useState(restaurant.contractStartDate?.slice(0, 10) ?? "");
  const [expiryDate, setExpiryDate] = useState(restaurant.contractExpiryDate?.slice(0, 10) ?? "");

  async function save() {
    try {
      const result = await superAdminFetch<{ message: string }>(
        `/api/super-admin/restaurants/${restaurant.id}/contract`,
        {
          method: "PATCH",
          body: JSON.stringify({
            contractStartDate: startDate || undefined,
            contractExpiryDate: expiryDate || undefined,
          }),
        },
      );
      toast.success(result.message);
      onSaved();
    } catch (error) {
      toast.error(error instanceof SuperAdminApiError ? error.message : "Could not update contract");
    }
  }

  const preview = useMemo(() => {
    if (!expiryDate) return null;
    const expiry = new Date(expiryDate);
    const remaining = Math.round((expiry.getTime() - Date.now()) / 86_400_000);
    return { remaining };
  }, [expiryDate]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-forest-700" /> Extend contract · {restaurant.name}
          </DialogTitle>
          <DialogDescription>
            Set a new expiry date. Access is restored server-side as soon as the contract is valid.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ext-start">Start date</Label>
            <Input id="ext-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ext-expiry">New expiry date</Label>
            <Input id="ext-expiry" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
          </div>
          {preview && (
            <p className="text-[13px] text-muted-foreground">
              {preview.remaining >= 0
                ? `${preview.remaining} days remaining after this change.`
                : `Warning: this date is in the past (${Math.abs(preview.remaining)} days ago).`}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy || !expiryDate}>
            <BadgePercent className="h-4 w-4" /> Save contract
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}