import { db } from "@/lib/db";
import { CustomerMenu } from "./customer-menu";

export const metadata = { title: "Restaurant menu" };

/**
 * Fallback customer menu route. In a multi-tenant deployment each restaurant is
 * canonically served at /m/[slug] (its QR URL). This route resolves the first
 * active restaurant so /m keeps working without a slug.
 */
export default async function MenuPage() {
  const restaurant = await db.restaurant.findFirst({
    where: { status: { not: "DELETED" }, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { slug: true },
  });

  if (!restaurant) {
    return (
      <main className="grid min-h-dvh place-items-center px-5">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-semibold">No active restaurant</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Register a restaurant from the Super Admin panel to publish its QR menu here.
          </p>
        </div>
      </main>
    );
  }

  return <CustomerMenu slug={restaurant.slug} />;
}