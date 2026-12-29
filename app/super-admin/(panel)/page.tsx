"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  PauseCircle,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/utils";
import type { RestaurantAdminDTO } from "@/lib/super-admin";
import { superAdminFetch } from "@/lib/super-admin-client";

type Stats = {
  totalRegistered: number;
  active: number;
  expired: number;
  suspended: number;
  deleted: number;
  expiringSoon30: number;
  expiringSoon7: number;
  recentlyRegistered: RestaurantAdminDTO[];
  generatedAt: string;
};

const STATUS_BADGE: Record<string, { label: string; variant: "success" | "warning" | "danger" | "secondary" | "accent" }> = {
  ACTIVE: { label: "Active", variant: "success" },
  EXPIRING_SOON: { label: "Expiring soon", variant: "warning" },
  EXPIRED: { label: "Expired", variant: "danger" },
  SUSPENDED: { label: "Suspended", variant: "secondary" },
  DELETED: { label: "Archived", variant: "muted" as "secondary" },
};

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
  href,
}: {
  label: string;
  value: number;
  icon: typeof Building2;
  tone: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="group rounded-2xl border border-border bg-card p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift"
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-3xl font-semibold tabular-nums">{value}</p>
        </div>
        <div className={`grid h-10 w-10 place-items-center rounded-xl ${tone}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </Link>
  );
}

export default function SuperAdminDashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    superAdminFetch<Stats>("/api/super-admin/stats")
      .then((data) => {
        if (alive) setStats(data);
      })
      .catch((error) => {
        if (alive) setError(error instanceof Error ? error.message : "Failed to load stats");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Platform overview across every registered restaurant.
          </p>
        </div>
        <Button asChild>
          <Link href="/super-admin/restaurants/new">
            <UtensilsCrossed className="h-4 w-4" /> Register a restaurant
          </Link>
        </Button>
      </div>

      {!stats && loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        stats && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <StatCard
                label="Total registered"
                value={stats.totalRegistered}
                icon={Building2}
                tone="bg-forest-50 text-forest-700"
                href="/super-admin/restaurants"
              />
              <StatCard
                label="Active"
                value={stats.active}
                icon={CheckCircle2}
                tone="bg-emerald-50 text-emerald-700"
                href="/super-admin/restaurants?filter=active"
              />
              <StatCard
                label="Expired"
                value={stats.expired}
                icon={AlertTriangle}
                tone="bg-red-50 text-red-600"
                href="/super-admin/restaurants?filter=expired"
              />
              <StatCard
                label="Suspended"
                value={stats.suspended}
                icon={PauseCircle}
                tone="bg-amber-50 text-amber-700"
                href="/super-admin/restaurants?filter=suspended"
              />
              <StatCard
                label="Expiring ≤ 30 days"
                value={stats.expiringSoon30}
                icon={CalendarClock}
                tone="bg-ember-50 text-ember-600"
                href="/super-admin/restaurants?filter=expiring-soon"
              />
              <StatCard
                label="Archived"
                value={stats.deleted}
                icon={Trash2}
                tone="bg-muted text-muted-foreground"
                href="/super-admin/restaurants?filter=deleted"
              />
            </div>

            {stats.expiringSoon7 > 0 && (
              <div className="flex items-center gap-3 rounded-2xl border border-ember-200 bg-ember-50 p-4 text-sm text-ember-800">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <p>
                  <strong>{stats.expiringSoon7}</strong>{" "}
                  {stats.expiringSoon7 === 1 ? "restaurant" : "restaurants"} expire within{" "}
                  <strong>7 days</strong>.{" "}
                  <Link href="/super-admin/contracts" className="font-semibold underline">
                    Extend contracts
                  </Link>{" "}
                  to keep them live.
                </p>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
                <h2 className="text-sm font-semibold">Expiring soon (≤ 30 days)</h2>
                <ul className="mt-3 space-y-2.5">
                  {(stats.recentlyRegistered ?? [])
                    .filter((r) => r.derivedStatus === "EXPIRING_SOON" || r.derivedStatus === "EXPIRED")
                    .length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Nothing expiring in the next 30 days among recent registrations.
                    </p>
                  ) : (
                    stats.recentlyRegistered
                      .filter((r) => r.derivedStatus === "EXPIRING_SOON" || r.derivedStatus === "EXPIRED")
                      .map((r) => (
                        <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{r.name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              expires {formatDateTime(r.contractExpiryDate)}
                            </p>
                          </div>
                          <Badge variant={STATUS_BADGE[r.derivedStatus]?.variant ?? "secondary"}>
                            {STATUS_BADGE[r.derivedStatus]?.label ?? r.derivedStatus}
                          </Badge>
                        </li>
                      ))
                  )}
                </ul>
                <Button asChild variant="outline" size="sm" className="mt-4">
                  <Link href="/super-admin/contracts">Manage contracts</Link>
                </Button>
              </section>

              <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
                <h2 className="text-sm font-semibold">Recently registered</h2>
                <ul className="mt-3 space-y-2.5">
                  {(stats.recentlyRegistered ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No restaurants yet. Register your first one.
                    </p>
                  ) : (
                    stats.recentlyRegistered.slice(0, 6).map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <Link
                            href={`/super-admin/restaurants?search=${encodeURIComponent(r.name)}`}
                            className="truncate font-medium hover:underline"
                          >
                            {r.name}
                          </Link>
                          <p className="text-[11px] text-muted-foreground">
                            {r.city ?? "—"}, {r.state ?? "—"} · /m/{r.slug}
                          </p>
                        </div>
                        <Badge variant={STATUS_BADGE[r.derivedStatus]?.variant ?? "secondary"}>
                          {STATUS_BADGE[r.derivedStatus]?.label ?? r.derivedStatus}
                        </Badge>
                      </li>
                    ))
                  )}
                </ul>
                <Button asChild variant="outline" size="sm" className="mt-4">
                  <Link href="/super-admin/restaurants">View all restaurants</Link>
                </Button>
              </section>
            </div>
          </>
        )
      )}
    </div>
  );
}