import { notFound } from 'next/navigation';
import { QuoteFormClient } from '@/components/quote/QuoteFormClient';
import { getBakeryBundleBySlug } from '@/lib/repositories/bakery-repo';

export const dynamic = 'force-dynamic';

export default async function BakeryQuotePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const bundle = await getBakeryBundleBySlug(slug);

  if (!bundle) {
    notFound();
  }

  return <QuoteFormClient bundle={bundle} />;
}
