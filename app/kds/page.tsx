import { requirePageStaff } from "@/lib/auth";
import { KdsBoard } from "./kds-board";

export const metadata = { title: "Kitchen display" };

export default async function KdsPage() {
  const staff = await requirePageStaff(["KITCHEN", "MANAGER", "OWNER"]);
  return <KdsBoard staffName={staff.name} />;
}
