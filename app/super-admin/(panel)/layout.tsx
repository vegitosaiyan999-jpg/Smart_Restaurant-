import { requireSuperAdminPage } from "@/lib/auth";
import { SuperAdminShell } from "./super-admin-shell";

export default async function SuperAdminPanelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Server-side gate: unauthenticated visitors are sent to the super-admin login.
  const admin = await requireSuperAdminPage();
  return (
    <SuperAdminShell adminName={admin.name} adminEmail={admin.email}>
      {children}
    </SuperAdminShell>
  );
}