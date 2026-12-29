"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, RefreshCw, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { RestaurantAdminDTO } from "@/lib/super-admin";
import { superAdminFetch, SuperAdminApiError } from "@/lib/super-admin-client";

type StaffAccount = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
};

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner Dashboard",
  MANAGER: "Manager Dashboard",
  CASHIER: "Cashier",
  KITCHEN: "Kitchen Dashboard (KDS)",
};

function generateClientPassword(length = 14): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "!@#$%&*"];
  const all = sets.join("");
  const arr = new Uint32Array(length);
  crypto.getRandomValues(arr);
  const chars: string[] = [];
  for (let i = 0; i < length; i++) {
    if (i < sets.length) {
      const set = sets[i]!;
      chars.push(set[arr[i]! % set.length]!);
    } else {
      chars.push(all[arr[i]! % all.length]!);
    }
  }
  return chars.join("");
}

export default function ManageCredentialsPage() {
  const [restaurants, setRestaurants] = useState<RestaurantAdminDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [staff, setStaff] = useState<StaffAccount[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lastGenerated, setLastGenerated] = useState<{ email: string; password: string } | null>(null);

  useEffect(() => {
    let alive = true;
    superAdminFetch<{ restaurants: RestaurantAdminDTO[] }>("/api/super-admin/restaurants")
      .then((data) => {
        if (!alive) return;
        setRestaurants(data.restaurants);
        const params = new URLSearchParams(window.location.search);
        const preset = params.get("restaurant");
        setSelectedId(
          preset && data.restaurants.some((r) => r.id === preset)
            ? preset
            : data.restaurants[0]?.id ?? "",
        );
      })
      .catch((error) => {
        toast.error(error instanceof Error ? error.message : "Failed to load restaurants");
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const loadCredentials = useCallback(async (restaurantId: string) => {
    if (!restaurantId) return;
    setStaff(null);
    try {
      const data = await superAdminFetch<{ staff: StaffAccount[] }>(
        `/api/super-admin/restaurants/${restaurantId}/credentials`,
      );
      setStaff(data.staff);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load credentials");
    }
  }, []);

  useEffect(() => {
    if (selectedId) void loadCredentials(selectedId);
  }, [selectedId, loadCredentials]);

  const selected = restaurants.find((r) => r.id === selectedId);

  async function patchCredential(
    staffId: string,
    payload: Record<string, unknown>,
    successMessage: string,
  ) {
    setBusyId(staffId);
    try {
      const result = await superAdminFetch<{
        staff: StaffAccount;
        generatedPassword: string | null;
        message: string;
      }>(`/api/super-admin/restaurants/${selectedId}/credentials/${staffId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (result.generatedPassword) {
        setLastGenerated({ email: result.staff.email, password: result.generatedPassword });
      }
      toast.success(result.message || successMessage);
      void loadCredentials(selectedId);
    } catch (error) {
      toast.error(error instanceof SuperAdminApiError ? error.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Manage Credentials</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Reset passwords, change login emails and revoke sessions for any restaurant&apos;s
          dashboards. Plaintext passwords are never stored.
        </p>
      </div>

      <div className="max-w-sm space-y-1.5">
        <Label htmlFor="cred-restaurant">Restaurant</Label>
        <Select
          id="cred-restaurant"
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
        >
          {restaurants.length === 0 && <option value="">Loading restaurants…</option>}
          {restaurants.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} {r.status !== "ACTIVE" ? `(${r.status.toLowerCase()})` : ""}
            </option>
          ))}
        </Select>
      </div>

      {lastGenerated && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-800">
          <div>
            <p className="flex items-center gap-1.5 font-semibold">
              <Sparkles className="h-4 w-4" /> Generated password (shown once)
            </p>
            <p className="mt-1">
              {lastGenerated.email} → <span className="font-mono font-bold">{lastGenerated.password}</span>
            </p>
            <p className="mt-1 text-[11px]">Copy it now — it isn&apos;t stored or shown again.</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setLastGenerated(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {loading || !staff ? (
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          {staff.map((account) => (
            <CredentialCard
              key={account.id}
              account={account}
              busy={busyId === account.id}
              onResetPassword={(password) =>
                patchCredential(account.id, { password }, "Password reset")
              }
              onGeneratePassword={() =>
                patchCredential(
                  account.id,
                  { generatePassword: true },
                  "New password generated",
                )
              }
              onChangeEmail={(email) =>
                patchCredential(account.id, { email }, "Login email updated")
              }
              onRevokeSessions={() =>
                patchCredential(
                  account.id,
                  { revokeSessions: true },
                  "Existing sessions revoked",
                )
              }
            />
          ))}
        </div>
      )}

      {selected && (
        <p className="text-[12px] text-muted-foreground">
          Managing <strong>{selected.name}</strong> · /m/{selected.slug}. Password changes take
          effect immediately and invalidate that account&apos;s existing sessions.
        </p>
      )}
    </div>
  );
}

function CredentialCard({
  account,
  busy,
  onResetPassword,
  onGeneratePassword,
  onChangeEmail,
  onRevokeSessions,
}: {
  account: StaffAccount;
  busy: boolean;
  onResetPassword: (password: string) => void;
  onGeneratePassword: () => void;
  onChangeEmail: (email: string) => void;
  onRevokeSessions: () => void;
}) {
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState(account.email);

  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-forest-50 text-forest-700">
            <UserRound className="h-4.5 w-4.5" />
          </div>
          <div>
            <p className="text-sm font-semibold">{ROLE_LABEL[account.role] ?? account.role}</p>
            <p className="text-[11px] text-muted-foreground">{account.name}</p>
          </div>
        </div>
        <Badge variant={account.isActive ? "success" : "muted"}>
          {account.isActive ? "Active" : "Disabled"}
        </Badge>
      </div>

      <div className="mt-4 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${account.id}-pw`}>New password</Label>
          <div className="flex gap-1.5">
            <Input
              id={`${account.id}-pw`}
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min. 8 characters"
              className="flex-1"
            />
            <Button
              variant="outline"
              size="icon"
              title="Generate a secure password"
              onClick={() => {
                const pw = generateClientPassword();
                setPassword(pw);
                onGeneratePassword();
              }}
            >
              <KeyRound className="h-4 w-4" />
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            disabled={busy || password.length < 8}
            onClick={() => {
              onResetPassword(password);
              setPassword("");
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Reset password
          </Button>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${account.id}-email`}>Login email</Label>
          <div className="flex gap-1.5">
            <Input
              id={`${account.id}-email`}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="flex-1"
            />
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !email.trim() || email === account.email}
              onClick={() => onChangeEmail(email.trim())}
            >
              Save
            </Button>
          </div>
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="w-full text-muted-foreground"
          disabled={busy}
          onClick={onRevokeSessions}
        >
          <ShieldCheck className="h-3.5 w-3.5" /> Revoke existing sessions
        </Button>
      </div>
    </div>
  );
}