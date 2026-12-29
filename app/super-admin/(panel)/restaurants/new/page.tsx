"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Building2,
  CalendarRange,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateTime } from "@/lib/utils";
import {
  superAdminFetch,
  SuperAdminApiError,
} from "@/lib/super-admin-client";
import type { RestaurantAdminDTO } from "@/lib/super-admin";

type FormState = {
  name: string;
  ownerName: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  contractStartDate: string;
  contractExpiryDate: string;
  ownerEmail: string;
  ownerPassword: string;
  ownerConfirm: string;
  managerName: string;
  managerEmail: string;
  managerPassword: string;
  managerConfirm: string;
  kitchenName: string;
  kitchenEmail: string;
  kitchenPassword: string;
  kitchenConfirm: string;
};

const EMPTY: FormState = {
  name: "",
  ownerName: "",
  address: "",
  city: "",
  state: "",
  pincode: "",
  phone: "",
  email: "",
  contractStartDate: "",
  contractExpiryDate: "",
  ownerEmail: "",
  ownerPassword: "",
  ownerConfirm: "",
  managerName: "",
  managerEmail: "",
  managerPassword: "",
  managerConfirm: "",
  kitchenName: "",
  kitchenEmail: "",
  kitchenPassword: "",
  kitchenConfirm: "",
};

/** Client-side strong password generator (the server hashes it with bcrypt). */
function generateClientPassword(length = 14): string {
  const sets = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnpqrstuvwxyz",
    "23456789",
    "!@#$%&*",
  ];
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
  const shuffle = new Uint32Array(length);
  crypto.getRandomValues(shuffle);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffle[i]! % (i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

function SectionTitle({
  icon: Icon,
  title,
  hint,
}: {
  icon: typeof Building2;
  title: string;
  hint: string;
}) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-forest-50 text-forest-700">
        <Icon className="h-4.5 w-4.5" />
      </div>
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

function CredentialFields({
  prefix,
  label,
  form,
  onChange,
  onGenerate,
  nameField,
}: {
  prefix: string;
  label: string;
  form: FormState;
  onChange: (field: keyof FormState, value: string) => void;
  onGenerate: (field: keyof FormState) => void;
  nameField?: keyof FormState;
}) {
  const password = form[prefix === "owner" ? "ownerPassword" : prefix === "manager" ? "managerPassword" : "kitchenPassword"] as string;
  const confirm = form[prefix === "owner" ? "ownerConfirm" : prefix === "manager" ? "managerConfirm" : "kitchenConfirm"] as string;
  const email = form[prefix === "owner" ? "ownerEmail" : prefix === "manager" ? "managerEmail" : "kitchenEmail"] as string;
  const pwField = (prefix === "owner" ? "ownerPassword" : prefix === "manager" ? "managerPassword" : "kitchenPassword") as keyof FormState;
  const confirmField = (prefix === "owner" ? "ownerConfirm" : prefix === "manager" ? "managerConfirm" : "kitchenConfirm") as keyof FormState;
  const emailField = (prefix === "owner" ? "ownerEmail" : prefix === "manager" ? "managerEmail" : "kitchenEmail") as keyof FormState;

  return (
    <div className="rounded-xl border border-border/70 bg-background/50 p-4">
      <p className="mb-3 text-[13px] font-semibold">{label}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {nameField && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`${prefix}-name`}>Display name (optional)</Label>
            <Input
              id={`${prefix}-name`}
              value={form[nameField]}
              onChange={(e) => onChange(nameField, e.target.value)}
              placeholder={`${label} name`}
            />
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`${prefix}-email`}>Login email / username</Label>
          <Input
            id={`${prefix}-email`}
            type="email"
            value={email}
            onChange={(e) => onChange(emailField, e.target.value)}
            placeholder={`${prefix}@restaurant.com`}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${prefix}-password`}>Password</Label>
          <div className="flex gap-1.5">
            <Input
              id={`${prefix}-password`}
              type="text"
              value={password}
              onChange={(e) => onChange(pwField, e.target.value)}
              placeholder="Min. 8 characters"
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              title="Generate a secure password"
              onClick={() => onGenerate(pwField)}
            >
              <KeyRound className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${prefix}-confirm`}>Confirm password</Label>
          <Input
            id={`${prefix}-confirm`}
            type="text"
            value={confirm}
            onChange={(e) => onChange(confirmField, e.target.value)}
            placeholder="Re-enter password"
          />
          {confirm && confirm !== password && (
            <p className="text-[11px] text-red-600">Passwords don&apos;t match.</p>
          )}
        </div>
      </div>
    </div>
  );
}

type CreatedResult = {
  restaurant: RestaurantAdminDTO;
  credentials: {
    owner: { email: string; role: string };
    manager: { email: string; role: string };
    kitchen: { email: string; role: string };
  };
  ownerPin: string;
  message: string;
};

export default function AddRestaurantPage() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreatedResult | null>(null);

  const onChange = (field: keyof FormState, value: string) =>
    setForm((prev) => ({ ...prev, [field]: value }));

  const onGenerate = (field: keyof FormState) => {
    const pw = generateClientPassword();
    setForm((prev) => ({
      ...prev,
      [field]: pw,
      // Keep the confirm field in sync so validation passes immediately.
      ...(field === "ownerPassword" ? { ownerConfirm: pw } : {}),
      ...(field === "managerPassword" ? { managerConfirm: pw } : {}),
      ...(field === "kitchenPassword" ? { kitchenConfirm: pw } : {}),
    }));
    toast.success("Secure password generated");
  };

  const contract = useMemo<{
    error: string;
  } | {
    totalDays: number;
    remainingDays: number;
    status: string;
    expiry: Date;
  } | null>(() => {
    if (!form.contractStartDate || !form.contractExpiryDate) return null;
    const start = new Date(form.contractStartDate);
    const expiry = new Date(form.contractExpiryDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(expiry.getTime())) {
      return { error: "Pick valid dates." };
    }
    if (expiry <= start) {
      return { error: "Expiry must be after the start date." };
    }
    const totalDays = Math.round((expiry.getTime() - start.getTime()) / 86_400_000);
    const remainingDays = Math.round((expiry.getTime() - Date.now()) / 86_400_000);
    let status = "Active";
    if (remainingDays < 0) status = "Expired";
    else if (remainingDays <= 30) status = "Expiring Soon";
    return { totalDays, remainingDays, status, expiry };
  }, [form.contractStartDate, form.contractExpiryDate]);

  function validate(): string | null {
    const required: Array<[keyof FormState, string]> = [
      ["name", "Restaurant name"],
      ["ownerName", "Owner full name"],
      ["address", "Address"],
      ["city", "City"],
      ["state", "State"],
      ["pincode", "PIN code"],
      ["phone", "Owner phone"],
      ["ownerEmail", "Owner login email"],
      ["managerEmail", "Manager login email"],
      ["kitchenEmail", "Kitchen login email"],
    ];
    for (const [field, label] of required) {
      if (!form[field].trim()) return `${label} is required.`;
    }
    if (!/^\d{4,10}$/.test(form.pincode.trim())) return "PIN code must be 4–10 digits.";
    if (!form.contractStartDate || !form.contractExpiryDate) return "Contract dates are required.";
    for (const role of ["owner", "manager", "kitchen"] as const) {
      const pw = form[`${role}Password` as keyof FormState] as string;
      const confirm = form[`${role}Confirm` as keyof FormState] as string;
      if (pw.length < 8) return `${role} password must be at least 8 characters.`;
      if (pw !== confirm) return `${role} passwords don't match.`;
    }
    if (contract && "error" in contract) return contract.error;
    return null;
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const problem = validate();
    if (problem) {
      toast.error(problem);
      return;
    }
    setSubmitting(true);
    try {
      const created = await superAdminFetch<CreatedResult>("/api/super-admin/restaurants", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          ownerName: form.ownerName.trim(),
          address: form.address.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pincode: form.pincode.trim(),
          phone: form.phone.trim(),
          email: form.email.trim() || null,
          contractStartDate: form.contractStartDate,
          contractExpiryDate: form.contractExpiryDate,
          ownerEmail: form.ownerEmail.trim(),
          ownerPassword: form.ownerPassword,
          managerEmail: form.managerEmail.trim(),
          managerPassword: form.managerPassword,
          managerName: form.managerName.trim() || undefined,
          kitchenEmail: form.kitchenEmail.trim(),
          kitchenPassword: form.kitchenPassword,
          kitchenName: form.kitchenName.trim() || undefined,
        }),
      });
      setResult(created);
      toast.success(created.message);
    } catch (error) {
      const message =
        error instanceof SuperAdminApiError ? error.message : "Could not register the restaurant";
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold">Restaurant registered</h1>
            <p className="text-sm text-muted-foreground">{result.message}</p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <h2 className="text-sm font-semibold">Public QR menu</h2>
            <p className="mt-1 break-all text-[13px] text-muted-foreground">{result.restaurant.menuUrl}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Badge variant="success">{result.restaurant.derivedStatus.replace("_", " ").toLowerCase()}</Badge>
              {result.restaurant.contractExpiryDate && (
                <Badge variant="secondary">
                  expires {formatDateTime(result.restaurant.contractExpiryDate)}
                </Badge>
              )}
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
              This slug-based URL is stable across contract renewals — the QR never needs
              reprinting. Print it from the restaurant profile.
            </p>
            <div className="mt-4 flex gap-2">
              <Button asChild size="sm">
                <Link href={`/super-admin/restaurants?search=${encodeURIComponent(result.restaurant.name)}`}>
                  View profile
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <a href={result.restaurant.menuUrl} target="_blank" rel="noreferrer">
                  Open menu
                </a>
              </Button>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <h2 className="text-sm font-semibold">Dashboard accounts created</h2>
            <ul className="mt-3 space-y-2 text-[13px]">
              <li className="flex justify-between gap-2">
                <span className="text-muted-foreground">Owner</span>
                <span className="font-medium">{result.credentials.owner.email}</span>
              </li>
              <li className="flex justify-between gap-2">
                <span className="text-muted-foreground">Manager</span>
                <span className="font-medium">{result.credentials.manager.email}</span>
              </li>
              <li className="flex justify-between gap-2">
                <span className="text-muted-foreground">Kitchen</span>
                <span className="font-medium">{result.credentials.kitchen.email}</span>
              </li>
            </ul>
            <div className="mt-4 rounded-xl bg-amber-50 p-3 text-[13px] text-amber-800">
              <p className="font-semibold">Owner discount PIN (shown once)</p>
              <p className="mt-1 font-mono text-lg tracking-[0.3em]">{result.ownerPin}</p>
              <p className="mt-1 text-[11px]">
                Used to approve discounts over 15%. Store it securely — it isn&apos;t shown again.
              </p>
            </div>
            <div className="mt-4 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => { setResult(null); setForm(EMPTY); }}>
                <RefreshCw className="h-3.5 w-3.5" /> Register another
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link href="/super-admin/restaurants">All restaurants</Link>
              </Button>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Add New Restaurant</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Register a tenant with its own dashboards, credentials and contract. Everything is
          saved in one database transaction.
        </p>
      </div>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
        <SectionTitle
          icon={Building2}
          title="Restaurant information"
          hint="Who and where this restaurant is."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="name">Restaurant name</Label>
            <Input id="name" value={form.name} onChange={(e) => onChange("name", e.target.value)} placeholder="e.g. Spice Route Kitchen" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ownerName">Owner full name</Label>
            <Input id="ownerName" value={form.ownerName} onChange={(e) => onChange("ownerName", e.target.value)} placeholder="e.g. Aarav Mehta" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone">Owner phone number</Label>
            <Input id="phone" value={form.phone} onChange={(e) => onChange("phone", e.target.value)} placeholder="+91 ..." />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="address">Address</Label>
            <Textarea id="address" value={form.address} onChange={(e) => onChange("address", e.target.value)} placeholder="Street, building…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="city">City</Label>
            <Input id="city" value={form.city} onChange={(e) => onChange("city", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="state">State</Label>
            <Input id="state" value={form.state} onChange={(e) => onChange("state", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pincode">PIN code</Label>
            <Input id="pincode" value={form.pincode} onChange={(e) => onChange("pincode", e.target.value)} inputMode="numeric" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Owner email (contact)</Label>
            <Input id="email" type="email" value={form.email} onChange={(e) => onChange("email", e.target.value)} placeholder="optional" />
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
        <SectionTitle
          icon={CalendarRange}
          title="Contract / subscription"
          hint="Pick exact start and expiry days. Enforced server-side on every request."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="contractStartDate">Contract start date</Label>
            <Input id="contractStartDate" type="date" value={form.contractStartDate} onChange={(e) => onChange("contractStartDate", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contractExpiryDate">Contract expiry date</Label>
            <Input id="contractExpiryDate" type="date" value={form.contractExpiryDate} onChange={(e) => onChange("contractExpiryDate", e.target.value)} />
          </div>
        </div>
        {contract && !("error" in contract) && (
          <div className="mt-4 grid gap-3 rounded-xl bg-muted/60 p-4 sm:grid-cols-4">
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground">Total duration</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums">{contract.totalDays} days</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground">Remaining days</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums">{Math.max(0, contract.remainingDays)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground">Expiry date</p>
              <p className="mt-0.5 text-sm font-semibold">{formatDateTime(contract.expiry.toISOString())}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground">Status</p>
              <p className="mt-0.5">
                <Badge variant={contract.status === "Active" ? "success" : contract.status === "Expiring Soon" ? "warning" : "danger"}>
                  {contract.status}
                </Badge>
              </p>
            </div>
          </div>
        )}
        {contract && "error" in contract && (
          <p className="mt-3 text-[13px] text-red-600">{contract.error}</p>
        )}
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Sparkles className="h-3 w-3" />
          Preview only — the authoritative expiry check runs on the server for every API request.
        </p>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
        <SectionTitle
          icon={KeyRound}
          title="Dashboard credentials"
          hint="Independent logins for Owner, Manager and Kitchen. Passwords are hashed (bcrypt), never stored in plaintext."
        />
        <div className="space-y-3">
          <CredentialFields
            prefix="owner"
            label="Owner Dashboard"
            form={form}
            onChange={onChange}
            onGenerate={onGenerate}
            nameField="ownerName"
          />
          <CredentialFields
            prefix="manager"
            label="Manager Dashboard"
            form={form}
            onChange={onChange}
            onGenerate={onGenerate}
            nameField="managerName"
          />
          <CredentialFields
            prefix="kitchen"
            label="Kitchen Dashboard (KDS)"
            form={form}
            onChange={onChange}
            onGenerate={onGenerate}
            nameField="kitchenName"
          />
        </div>
        <div className="mt-3 rounded-xl bg-forest-50 p-3 text-[12px] leading-relaxed text-forest-800">
          <p className="font-semibold">Customer dashboard (public QR menu)</p>
          <p className="mt-0.5">
            No login required. A unique slug-based URL (e.g. <code>/m/your-slug</code>) and QR
            code are generated automatically on creation, and access follows the restaurant&apos;s
            active status.
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setForm(EMPTY)} disabled={submitting}>
          <RefreshCw className="h-4 w-4" /> Reset form
        </Button>
        <Button type="button" variant="outline" asChild>
          <Link href="/super-admin">Cancel</Link>
        </Button>
        <Button type="submit" disabled={submitting}>
          <UtensilsCrossed className="h-4 w-4" />
          {submitting ? "Creating restaurant…" : "Create Restaurant"}
        </Button>
      </div>
    </form>
  );
}
