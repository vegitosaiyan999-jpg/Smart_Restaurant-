"use client";

import { useCallback, useEffect, useState } from "react";
import { ScrollText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/utils";
import { superAdminFetch } from "@/lib/super-admin-client";

type LogEntry = {
  id: string;
  action: string;
  description: string;
  createdAt: string;
  admin: { name: string; email: string } | null;
  restaurant: { name: string; slug: string } | null;
};

type RestaurantOption = { id: string; name: string };

const ACTION_LABEL: Record<string, string> = {
  "restaurant.registered": "Registered",
  "restaurant.updated": "Updated",
  "restaurant.archived": "Archived",
  "restaurant.suspended": "Suspended",
  "restaurant.activated": "Reactivated",
  "restaurant.contract_updated": "Contract",
  "credentials.updated": "Credentials",
  "super_admin.password_changed": "Admin password",
};

export default function ActivityLogsPage() {
  const [logs, setLogs] = useState<LogEntry[] | null>(null);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [restaurantId, setRestaurantId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async (rid: string, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const params = new URLSearchParams();
      if (rid) params.set("restaurantId", rid);
      params.set("take", append ? "200" : "100");
      const data = await superAdminFetch<{ logs: LogEntry[] }>(
        `/api/super-admin/logs?${params.toString()}`,
      );
      setLogs((prev) => (append ? [...(prev ?? []), ...data.logs] : data.logs));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void load("");
    superAdminFetch<{ restaurants: RestaurantOption[] }>("/api/super-admin/restaurants")
      .then((data) =>
        setRestaurants(data.restaurants.map((r) => ({ id: r.id, name: r.name }))),
      )
      .catch(() => undefined);
  }, [load]);

  useEffect(() => {
    void load(restaurantId);
  }, [restaurantId, load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Activity Logs</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            A complete audit trail of Super Admin actions across the platform.
          </p>
        </div>
        <div className="w-56">
          <Select
            value={restaurantId}
            onChange={(e) => setRestaurantId(e.target.value)}
            aria-label="Filter by restaurant"
          >
            <option value="">All restaurants</option>
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {loading && !logs ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Restaurant</th>
                <th className="px-4 py-3">Admin</th>
                <th className="px-4 py-3">When</th>
              </tr>
            </thead>
            <tbody>
              {(logs ?? []).map((log) => (
                <tr key={log.id} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-3">
                    <Badge variant="secondary">
                      {ACTION_LABEL[log.action] ?? log.action}
                    </Badge>
                  </td>
                  <td className="max-w-md px-4 py-3 text-muted-foreground">
                    {log.description}
                  </td>
                  <td className="px-4 py-3">
                    {log.restaurant ? (
                      <span className="font-medium">{log.restaurant.name}</span>
                    ) : (
                      <span className="text-muted-foreground">Platform</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {log.admin?.name ?? "System"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {formatDateTime(log.createdAt)}
                  </td>
                </tr>
              ))}
              {(logs ?? []).length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                    No activity recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {(logs ?? []).length >= 100 && (
            <div className="border-t border-border p-3 text-center">
              <Button
                variant="ghost"
                size="sm"
                disabled={loadingMore}
                onClick={() => void load(restaurantId, true)}
              >
                <ScrollText className="h-3.5 w-3.5" />
                {loadingMore ? "Loading…" : "Load more"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}