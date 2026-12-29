"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogIn, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { storeSuperToken } from "@/lib/super-admin-client";

export default function SuperAdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("superadmin@restaurantos.test");
  const [password, setPassword] = useState("SuperAdmin@123");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const response = await fetch("/api/super-admin/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Could not sign in");
      }
      storeSuperToken(data.token);
      toast.success(`Welcome, ${data.admin.name}`);
      router.push(data.redirectTo ?? "/super-admin");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not sign in");
      setPending(false);
    }
  }

  return (
    <main className="landing-grid hero-glow grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <BrandMark className="h-11 w-11" />
          <div>
            <h1 className="text-xl font-semibold leading-tight">Smart Restaurant OS</h1>
            <p className="text-sm text-muted-foreground">Super Admin · private panel</p>
          </div>
        </div>
        <form
          onSubmit={onSubmit}
          className="rounded-3xl border border-border bg-card p-6 shadow-lift sm:p-7"
        >
          <div className="mb-5 flex items-center gap-2 rounded-xl bg-forest-50 p-3 text-[13px] font-medium text-forest-800">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            Restricted area — restaurant staff and customers cannot access this panel.
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sa-email">Admin email</Label>
              <Input
                id="sa-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="superadmin@restaurantos.test"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sa-password">Password</Label>
              <Input
                id="sa-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••"
              />
            </div>
            <Button type="submit" className="w-full" disabled={pending} size="lg">
              {pending ? (
                <>
                  <LogIn className="h-4 w-4 animate-pulse" /> Signing in…
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" /> Sign in to Super Admin
                </>
              )}
            </Button>
          </div>
          <div className="mt-5 rounded-xl bg-muted/60 p-3.5 text-xs leading-relaxed text-muted-foreground">
            <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
              <Sparkles className="h-3.5 w-3.5" /> Demo super admin
            </p>
            superadmin@restaurantos.test / SuperAdmin@123
          </div>
        </form>
        <p className="mt-5 text-center text-xs text-muted-foreground">
          Restaurant staff sign in at{" "}
          <a
            className="font-semibold text-forest-700 underline-offset-2 hover:underline"
            href="/login"
          >
            /login
          </a>
        </p>
      </div>
    </main>
  );
}