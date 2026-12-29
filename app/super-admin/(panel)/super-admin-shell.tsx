"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  FilePlus2,
  KeyRound,
  LayoutGrid,
  LogOut,
  ReceiptText,
  ScrollText,
  UserCog,
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand-mark";
import { cn } from "@/lib/utils";
import { storeSuperToken } from "@/lib/super-admin-client";

const NAV = [
  { href: "/super-admin", label: "Dashboard", icon: LayoutGrid, exact: true },
  { href: "/super-admin/restaurants/new", label: "Add New Restaurant", icon: FilePlus2 },
  { href: "/super-admin/restaurants", label: "Registered Restaurants", icon: BarChart3 },
  { href: "/super-admin/credentials", label: "Manage Credentials", icon: KeyRound },
  { href: "/super-admin/contracts", label: "Contract Management", icon: ReceiptText },
  { href: "/super-admin/logs", label: "Activity Logs", icon: ScrollText },
  { href: "/super-admin/account", label: "Account / Security", icon: UserCog },
];

function isActive(pathname: string, item: (typeof NAV)[number]): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function SuperAdminShell({
  adminName,
  adminEmail,
  children,
}: {
  adminName: string;
  adminEmail: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    try {
      await fetch("/api/super-admin/auth/logout", { method: "POST" });
    } catch {
      // Best-effort; the client token is cleared regardless.
    }
    storeSuperToken(null);
    toast.success("Signed out of Super Admin");
    router.push("/super-admin/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      <aside className="border-b border-border bg-forest-950 text-cream md:w-64 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 px-5 py-5">
          <BrandMark className="h-10 w-10 bg-cream text-forest-900" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight">Super Admin</p>
            <p className="truncate text-[11px] text-cream/60">{adminEmail}</p>
          </div>
        </div>
        <nav className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible md:pb-4">
          {NAV.map((item) => {
            const active = isActive(pathname, item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors",
                  active
                    ? "bg-cream text-forest-950"
                    : "text-cream/70 hover:bg-cream/10 hover:text-cream",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="hidden border-t border-cream/10 px-3 py-4 md:block">
          <div className="mb-3 px-3">
            <p className="truncate text-xs font-semibold">{adminName}</p>
            <p className="text-[11px] text-cream/50">Platform owner</p>
          </div>
          <button
            onClick={() => void logout()}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium text-cream/70 transition-colors hover:bg-cream/10 hover:text-cream"
          >
            <LogOut className="h-4 w-4" /> Logout
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>

      {/* Mobile logout (the desktop footer is hidden on small screens). */}
      <div className="border-t border-border bg-card px-4 py-3 md:hidden">
        <button
          onClick={() => void logout()}
          className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground"
        >
          <LogOut className="h-4 w-4" /> Logout ({adminName})
        </button>
      </div>
    </div>
  );
}