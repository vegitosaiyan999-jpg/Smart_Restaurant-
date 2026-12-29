import { requirePageStaff } from "@/lib/auth";
import { ManagerWorkspace } from "./manager-workspace";

export const metadata = { title: "Manager workspace" };

export default async function ManagerPage() {
  const staff = await requirePageStaff(["OWNER", "MANAGER", "CASHIER"]);
  return (
    <ManagerWorkspace
      staffName={staff.name}
      role={staff.role}
      restaurantId={staff.restaurantId}
    />
  );
}
