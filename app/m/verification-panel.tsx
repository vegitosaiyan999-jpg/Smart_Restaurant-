"use client";

import { useState } from "react";
import { ArrowLeft, KeyRound, LocateFixed, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import type { PublicRestaurantDTO } from "@/lib/types";

type VerificationResult = {
  verified: boolean;
  method: "LOCATION" | "PIN";
  verificationToken: string;
};

export function VerificationPanel({
  slug,
  tableId,
  restaurant,
  onVerified,
  onBack,
}: {
  slug: string;
  tableId: string;
  restaurant: PublicRestaurantDTO;
  onVerified: (result: VerificationResult) => void;
  onBack: () => void;
}) {
  const [mode, setMode] = useState<"location" | "pin">("location");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);

  const table = restaurant.tables.find((t) => t.id === tableId);

  async function useLocation() {
    if (!navigator.geolocation) {
      setLocationError("This browser can't share location — use the table PIN instead.");
      return;
    }
    setBusy(true);
    setLocationError(null);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0,
        });
      });
      const result = await apiFetch<{
        verified: boolean;
        method: "LOCATION";
        distanceMeters: number;
        verificationToken: string;
      }>("/api/verify/location", {
        method: "POST",
        body: JSON.stringify({
          slug,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }),
      });
      onVerified({
        verified: true,
        method: "LOCATION",
        verificationToken: result.verificationToken,
      });
    } catch (error) {
      if (error instanceof ClientApiError) {
        setLocationError(error.message);
      } else if (error instanceof GeolocationPositionError) {
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. Enter your table PIN instead — the PIN works just as well."
            : "Couldn't read your location. Try the table PIN option.",
        );
      } else {
        setLocationError("Location check failed. Use the PIN option instead.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function usePin(event: React.FormEvent) {
    event.preventDefault();
    if (!/^\d{4}$/.test(pin)) {
      toast.error("Enter the 4-digit PIN from your table card");
      return;
    }
    setBusy(true);
    try {
      const result = await apiFetch<{
        verified: boolean;
        method: "PIN";
        verificationToken: string;
      }>("/api/verify/pin", {
        method: "POST",
        body: JSON.stringify({ slug, tableId, pin }),
      });
      onVerified({
        verified: true,
        method: "PIN",
        verificationToken: result.verificationToken,
      });
    } catch (error) {
      setAttempts((n) => n + 1);
      toast.error(error instanceof Error ? error.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-6 pb-4 pt-5">
        <button
          onClick={onBack}
          className="mb-3 flex items-center gap-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to cart
        </button>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-forest-700" />
          <h2 className="text-lg font-semibold">Verify {table?.name ?? "your table"}</h2>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Dine-in orders need proof you&apos;re at the table: auto-verify by location,
          or type the 4-digit PIN printed on the table card. Takeaway and delivery
          skip this step.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/70 p-1">
          <button
            onClick={() => setMode("location")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-all ${
              mode === "location"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LocateFixed className="h-4 w-4" /> Use my location
          </button>
          <button
            onClick={() => setMode("pin")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-all ${
              mode === "pin"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <KeyRound className="h-4 w-4" /> Table PIN
          </button>
        </div>

        {mode === "location" ? (
          <div className="mt-5 rounded-2xl border border-border bg-card p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <LocateFixed className="h-4 w-4 text-forest-700" /> Automatic check
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              We&apos;ll compare your device location with{" "}
              <strong className="text-foreground">{restaurant.name}</strong> (
              {restaurant.settings.locationRadiusMeters}m radius). If you&apos;re within range,
              you&apos;re verified instantly.
            </p>
            <Button className="mt-4 w-full" onClick={useLocation} disabled={busy}>
              {busy ? "Checking location…" : "Verify with location"}
            </Button>
            {locationError && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-[13px] leading-snug text-amber-800">
                {locationError}
              </p>
            )}
            <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
              Location is checked server-side against restaurant coordinates —
              your browser never sends it to any third party.
            </p>
          </div>
        ) : (
          <form onSubmit={usePin} className="mt-5 rounded-2xl border border-border bg-card p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="h-4 w-4 text-forest-700" /> PIN from your table
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              Each card at {restaurant.name} carries a unique 4-digit PIN. Ask your
              server if the card is missing.
            </p>
            <div className="mt-4 space-y-2">
              <Label htmlFor="pin">Table PIN</Label>
              <Input
                id="pin"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                placeholder="0000"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                className="text-center text-2xl font-bold tracking-[0.5em]"
              />
              {attempts > 0 && (
                <p className="text-[11px] text-amber-700">
                  {attempts === 1
                    ? "That PIN didn't match. Check the card and try again."
                    : `${attempts} wrong attempts — after 8 in 15 minutes this table gets a short cooldown.`}
                </p>
              )}
            </div>
            <Button type="submit" className="mt-4 w-full" disabled={busy || pin.length !== 4}>
              {busy ? "Checking PIN…" : "Verify table"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
