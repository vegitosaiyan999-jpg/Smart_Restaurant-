"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/utils";
import {
  storeSuperToken,
  superAdminFetch,
  SuperAdminApiError,
} from "@/lib/super-admin-client";

type AdminProfile = {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  lastLoginAt: string | null;
};

export default function AccountSecurityPage() {
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    superAdminFetch<{ admin: AdminProfile }>("/api/super-admin/auth/me")
      .then((data) => alive && setAdmin(data.admin))
      .catch((error) => {
        if (alive) toast.error(error instanceof Error ? error.message : "Failed to load profile");
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New passwords don't match");
      return;
    }
    setBusy(true);
    try {
      const result = await superAdminFetch<{ message: string; sessionInvalidated: boolean }>(
        "/api/super-admin/auth/password",
        {
          method: "PATCH",
          body: JSON.stringify({ currentPassword, newPassword }),
        },
      );
      toast.success(result.message);
      // The version bump invalidated every session, including this one.
      storeSuperToken(null);
      setTimeout(() => {
        router.push("/super-admin/login");
        router.refresh();
      }, 1200);
    } catch (error) {
      toast.error(
        error instanceof SuperAdminApiError ? error.message : "Could not change password",
      );
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Account / Security</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your Super Admin profile and password. Changing it invalidates all existing sessions.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <UserRound className="h-4 w-4 text-forest-700" /> Profile
          </h2>
          {loading || !admin ? (
            <Skeleton className="mt-4 h-24 rounded-xl" />
          ) : (
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Name</dt>
                <dd className="font-medium">{admin.name}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Email</dt>
                <dd className="font-medium">{admin.email}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Role</dt>
                <dd>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-2.5 py-1 text-[11px] font-semibold text-cream">
                    <ShieldCheck className="h-3 w-3" /> Super Admin
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Last sign-in</dt>
                <dd className="font-medium">
                  {admin.lastLoginAt ? formatDateTime(admin.lastLoginAt) : "—"}
                </dd>
              </div>
            </dl>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4 text-forest-700" /> Change password
          </h2>
          <form onSubmit={changePassword} className="mt-4 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="current-password">Current password</Label>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 8 characters"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              {confirmPassword && confirmPassword !== newPassword && (
                <p className="text-[11px] text-red-600">Passwords don&apos;t match.</p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              <KeyRound className="h-4 w-4" />
              {busy ? "Updating…" : "Update password"}
            </Button>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              After changing your password you&apos;ll be signed out everywhere and asked to sign
              in again with the new password.
            </p>
          </form>
        </section>
      </div>
    </div>
  );
}