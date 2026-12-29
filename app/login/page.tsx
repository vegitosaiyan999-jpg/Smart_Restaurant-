import { redirect } from "next/navigation";
import { getPageStaff } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const staff = await getPageStaff();
  if (staff?.isActive) redirect("/dashboard");
  return <LoginForm />;
}
