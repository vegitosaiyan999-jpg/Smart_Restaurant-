"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LogIn, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch, storeToken } from "@/lib/client-api";

type LoginResponse = {
  token: string;
  user: { name: string; email: string; role: string };
  redirectTo: string;
};

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("owner@spiceroute.test");
  const [password, setPassword] = useState("Owner@123");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const result = await apiFetch<LoginResponse>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      storeToken(result.token);
      toast.success(`Welcome back, ${result.user.name.split(" ")[0]}`);
      router.push(result.redirectTo);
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
            <p className="text-sm text-muted-foreground">Staff sign-in</p>
          </div>
        </div>
        <form onSubmit={onSubmit} className="rounded-3xl border border-border bg-card p-6 shadow-lift sm:p-7">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@spiceroute.test"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            <Button type="submit" className="w-full" disabled={pending} size="lg">
              {pending ? (
                <>
                  <LogIn className="h-4 w-4 animate-pulse" /> Signing in…
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" /> Sign in
                </>
              )}
            </Button>
          </div>
          <div className="mt-5 rounded-xl bg-forest-50 p-3.5 text-xs leading-relaxed text-forest-800">
            <p className="mb-2 flex items-center gap-1.5 font-semibold">
              <Sparkles className="h-3.5 w-3.5" /> Demo accounts
            </p>
            <ul className="space-y-1">
              <li><strong>Owner</strong> — owner@spiceroute.test / Owner@123</li>
              <li><strong>Manager</strong> — manager@spiceroute.test / Manager@123</li>
              <li><strong>Cashier</strong> — cashier@spiceroute.test / Cashier@123</li>
              <li><strong>Kitchen</strong> — kitchen@spiceroute.test / Kitchen@123</li>
            </ul>
          </div>
        </form>
        <p className="mt-5 text-center text-xs text-muted-foreground">
          Guests: scan the table QR or open <Link className="font-semibold text-forest-700 underline-offset-2 hover:underline" href="/m">/m</Link>
        </p>
      </div>
    </main>
  );
}
