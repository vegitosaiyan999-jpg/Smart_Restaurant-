"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, CalendarRange } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/utils";
import type { RestaurantAdminDTO } from "@/lib/super-admin";
import { superAdminFetch, SuperAdminApiError } from "@/lib/super-admin-client";

const STATUS_META: Record<string, { label: string; variant: "success" | "warning" | "danger" | "secondary" | "muted" }> = {
  ACTIVE: { label: "Active", variant: "success" },
  EXPIRING_SOON: { label: "Expiring soon", variant: "warning" },
  EXPIRED: { label: "Expired", variant: "danger" },
  SUSPENDED: { label: "Suspended", variant: "secondary" },
  DELETED: { label: "Archived", variant: "muted" },
};

export default function ContractManagementPage() {
  const [restaurants, setRestaurants] = useState<RestaurantAdminDTO[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await superAdminFetch<{ restaurants: RestaurantAdminDTO[] }>(
        "/api/super-admin/restaurants?filter=all",
      );
      // Soonest expiry first so urgent renewals surface at the top.
      const sorted = [...data.restaurants].sort((a, b) => {
        const ax = a.contractExpiryDate ? new Date(a.contractExpiryDate).getTime() : Infinity;
        const bx = b.contractExpiryDate ? new Date(b.contractExpiryDate).getTime() : Infinity;
        return ax - bx;
      });
      setRestaurants(sorted);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to load contracts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function extend(restaurant: RestaurantAdminDTO) {
    const value = dates[restaurant.id];
    if (!value) {
      toast.error("Pick a new expiry date first");
      return;
    }
    setSavingId(restaurant.id);
    try {
      const result = await superAdminFetch<{ message: string }>(
        `/api/super-admin/restaurants/${restaurant.id}/contract`,
        { method: "PATCH", body: JSON.stringify({ contractExpiryDate: value }) },
      );
      toast.success(result.message);
      void load();
    } catch (error) {
      toast.error(error instanceof SuperAdminApiError ? error.message : "Could not extend contract");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Contract Management</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every restaurant has an independent contract. Expiry is enforced server-side on every
          request — extend a date to restore access instantly.
        </p>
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
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Restaurant</th>
                <th className="px-4 py-3">Start</th>
                <th className="px-4 py-3">Expiry</th>
                <th className="px-4 py-3">Days left</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Extend expiry</th>
              </tr>
            </thead>
            <tbody>
              {(restaurants ?? []).map((r) => {
                const meta = STATUS_META[r.derivedStatus] ?? STATUS_META.ACTIVE!;
                return (
                  <tr key={r.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{r.name}</p>
                      <p className="text-[11px] text-muted-foreground">/m/{r.slug}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {r.contractStartDate ? formatDateTime(r.contractStartDate) : "—"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {r.contractExpiryDate ? formatDateTime(r.contractExpiryDate) : "No expiry"}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {r.remainingDays === null ? "—" : r.remainingDays}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="date"
                          value={dates[r.id] ?? r.contractExpiryDate?.slice(0, 10) ?? ""}
                          onChange={(e) => setDates({ ...dates, [r.id]: e.target.value })}
                          className="h-9 w-40"
                          aria-label={`New expiry for ${r.name}`}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={savingId === r.id}
                          onClick={() => void extend(r)}
                        >
                          <CalendarPlus className="h-3.5 w-3.5" />
                          {savingId === r.id ? "Saving…" : "Extend"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {(restaurants ?? []).length === 0 && !loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                    No restaurants registered yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center gap-2 rounded-2xl border border-border bg-card p-4 text-[13px] text-muted-foreground">
        <CalendarRange className="h-4 w-4 shrink-0 text-forest-700" />
        <p>
          A restaurant whose contract lapses keeps its data but stops serving its QR menu,
          dashboards and ordering APIs until the contract is extended or it is reactivated.
        </p>
      </div>
    </div>
  );
}