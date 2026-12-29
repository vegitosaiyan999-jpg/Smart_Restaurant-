"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { storeToken } from "@/lib/client-api";

/**
 * Visible logout action for authenticated staff (Owner / Manager / Cashier /
 * Kitchen). It calls the existing logout API, clears the client-side staff
 * token and auth state, then redirects to /login. Staff Socket.IO sockets are
 * owned by the surrounding page component and are disconnected when that
 * component unmounts on redirect; clearing the token also prevents a stale
 * token from reconnecting.
 */
export function StaffLogoutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      // Even if the request fails, clear client state and sign out locally.
    }
    storeToken(null);
    try {
      window.sessionStorage.removeItem("sro_token");
    } catch {
      // Storage may be unavailable; cookie auth is the source of truth.
    }
    window.location.assign("/login");
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void logout()}
      disabled={busy}
      className={className}
      aria-label="Log out"
    >
      <LogOut className="h-4 w-4" />
      <span className={busy ? "" : "hidden sm:inline"}>{busy ? "Signing out…" : "Log out"}</span>
    </Button>
  );
}