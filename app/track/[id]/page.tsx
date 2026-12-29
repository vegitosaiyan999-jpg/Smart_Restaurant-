import { OrderTracker } from "../order-tracker";

export const metadata = { title: "Track your order" };

export default async function TrackPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <OrderTracker orderId={id} />;
}
