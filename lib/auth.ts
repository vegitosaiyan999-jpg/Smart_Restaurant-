import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SUPER_ADMIN_SESSION_COOKIE } from "./api";
import { db } from "./db";
import {
  verifyToken,
  type StaffRole,
  type StaffTokenPayload,
  type SuperAdminTokenPayload,
} from "./jwt";
import {
  contractRemainingDays,
  deriveRestaurantStatus,
  isRestaurantAccessible,
} from "./tenancy";

export async function getPageStaff() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  const payload = await verifyToken<StaffTokenPayload>(token);
  if (!payload || payload.type !== "staff") return null;
  const staff = await db.staff.findUnique({
    where: { id: payload.sub },
    include: {
      restaurant: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          isActive: true,
          contractStartDate: true,
          contractExpiryDate: true,
        },
      },
    },
  });
  if (!staff || !staff.isActive) return null;
  if ((payload.ver ?? 0) !== staff.tokenVersion) return null;
  const derived = deriveRestaurantStatus(staff.restaurant);
  return {
    ...staff,
    access: {
      derived,
      accessible: isRestaurantAccessible(derived),
      remainingDays: contractRemainingDays(staff.restaurant),
    },
  };
}

export async function requirePageStaff(roles?: StaffRole[]) {
  const staff = await getPageStaff();
  if (!staff || !staff.isActive) redirect("/login");
  if (roles && !roles.includes(staff.role as StaffRole)) redirect("/dashboard");
  // Expired / suspended / deleted restaurants lose dashboard access immediately.
  if (!staff.access.accessible) {
    redirect(`/login?reason=${staff.access.derived.toLowerCase()}`);
  }
  return staff;
}

export function homeForRole(role: string): string {
  switch (role) {
    case "OWNER":
      return "/owner";
    case "KITCHEN":
      return "/kds";
    default:
      return "/manager";
  }
}

export async function getSuperAdminPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SUPER_ADMIN_SESSION_COOKIE)?.value;
  const payload = await verifyToken<SuperAdminTokenPayload>(token);
  if (!payload || payload.type !== "superadmin") return null;
  const admin = await db.superAdmin.findUnique({ where: { id: payload.sub } });
  if (!admin || !admin.isActive) return null;
  if ((payload.ver ?? 0) !== admin.tokenVersion) return null;
  return admin;
}

export async function requireSuperAdminPage() {
  const admin = await getSuperAdminPage();
  if (!admin) redirect("/super-admin/login");
  return admin;
}