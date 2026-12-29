import Link from "next/link";
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  LayoutDashboard,
  ReceiptText,
  UtensilsCrossed,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StaffLogoutButton } from "@/components/staff-logout-button";
import { requirePageStaff } from "@/lib/auth";
import { titleCase } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

const roleRoutes: Record<string, { href: string; label: string; icon: typeof ChefHat }> = {
  OWNER: { href: "/owner", label: "Owner dashboard", icon: LayoutDashboard },
  MANAGER: { href: "/manager", label: "Manager workspace", icon: ReceiptText },
  CASHIER: { href: "/manager", label: "Billing & tables", icon: ClipboardList },
  KITCHEN: { href: "/kds", label: "Kitchen display", icon: ChefHat },
};

export default async function DashboardPage() {
  const staff = await requirePageStaff();
  const route = roleRoutes[staff.role] ?? roleRoutes.MANAGER!;
  const Icon = route.icon;

  return (
    <main className="landing-grid hero-glow grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-md text-center">
        <BrandMark className="mx-auto mb-5 h-12 w-12" />
        <h1 className="text-2xl font-semibold">
          Welcome, {staff.name.split(" ")[0]}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Signed in as <Badge variant="secondary">{titleCase(staff.role)}</Badge> at{" "}
          {staff.restaurant.name}
        </p>
        <div className="mt-8 grid gap-3">
          <Button asChild size="lg">
            <Link href={route.href}>
              <Icon className="h-4 w-4" /> {route.label}
            </Link>
          </Button>
          <div className="grid grid-cols-2 gap-3">
            <Button asChild variant="outline">
              <Link href="/m">
                <UtensilsCrossed className="h-4 w-4" /> Guest menu
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/owner">
                <BarChart3 className="h-4 w-4" /> Analytics
              </Link>
            </Button>
          </div>
        </div>
        <div className="mt-6 flex justify-center">
          <StaffLogoutButton />
        </div>
      </div>
    </main>
  );
}
