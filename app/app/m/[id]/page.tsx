import { notFound } from 'next/navigation';
import { MarketPage } from '../../../components/home.tsx';
import { getMarket } from '../../../lib/server.ts';
import { initialData, withTimeout } from '../../../lib/initial.ts';

export const revalidate = 5;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  // A quick tug made seconds ago may not be in the cached list yet, so read it directly.
  const [initial, market] = await Promise.all([initialData(), withTimeout(getMarket(id), 8_000)]);
  return <><h1 className="tg-sr">Tug market #{id}</h1><MarketPage id={id} initial={initial} market={market} /></>;
}
