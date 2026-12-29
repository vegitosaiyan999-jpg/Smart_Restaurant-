import { requirePageStaff } from "@/lib/auth";
import { OwnerDashboard } from "./owner-dashboard";

export const metadata = { title: "Owner dashboard" };

export default async function OwnerPage() {
  const staff = await requirePageStaff(["OWNER"]);
  return <OwnerDashboard staffName={staff.name} />;
}
