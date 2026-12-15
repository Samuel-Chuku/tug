import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MarketPage } from '../../../components/home.tsx';
import { getMarket } from '../../../lib/server.ts';
import { initialData, withTimeout } from '../../../lib/initial.ts';

export const revalidate = 5;

// One lookup per request, shared by the title and the page (the server's 5 s market cache; no new RPC load).
const marketFor = cache((id: string) => withTimeout(getMarket(id), 8_000));

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const m = /^\d{1,20}$/.test(id) ? await marketFor(id) : undefined;
    return { title: m ? `Market #${id} · ${m.a.label} vs ${m.b.label} · Tug` : `Market #${id} · Tug` };
  } catch {
    return { title: `Market #${id} · Tug` };
  }
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  // A quick tug made seconds ago may not be in the cached list yet, so read it directly.
  const [initial, market] = await Promise.all([initialData(), marketFor(id)]);
  return <><h1 className="tg-sr">Tug market #{id}</h1><MarketPage id={id} initial={initial} market={market} /></>;
}
