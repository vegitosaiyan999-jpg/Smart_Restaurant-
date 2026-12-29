import { CustomerMenu } from "../customer-menu";

export const metadata = { title: "Restaurant menu" };

/** Canonical per-restaurant QR menu. Each registered restaurant gets a stable
 *  slug-based URL (encoded in its QR code) that survives contract renewals. */
export default async function MenuBySlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <CustomerMenu slug={slug} />;
}