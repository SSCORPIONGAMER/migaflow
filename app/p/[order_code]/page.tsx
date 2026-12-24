import { OrderTrackingClient } from '@/components/tracking/OrderTrackingClient';

export const dynamic = 'force-dynamic';

export default async function PublicOrderTrackingPage({
  params,
}: {
  params: Promise<{ order_code: string }>;
}) {
  const { order_code } = await params;
  return <OrderTrackingClient orderCode={order_code} />;
}
