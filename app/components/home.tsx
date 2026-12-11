'use client';
import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { arrange, collectable, usdc } from '../lib/market.ts';
import type { Config, Market, Position } from '../lib/tug.ts';
import { useApi, useNow } from './hooks.ts';
import { MarketView } from './market-view.tsx';

export function useTug() {
  const { publicKey } = useWallet();
  const all = useApi<{ markets: Market[]; config: Config }>('/api/markets', 15_000);
  const mine = useApi<{ positions: Position[] }>(publicKey ? `/api/positions?owner=${publicKey.toBase58()}` : undefined, 30_000);
  const positions = publicKey ? mine.data?.positions ?? [] : [];
  return { ...all, positions, refresh: () => { void all.reload(); void mine.reload(); } };
}

export function Home() {
  const { data, error, positions, refresh } = useTug(), now = useNow();
  if (!data || !now) return <p role="status">{error ?? 'Loading markets…'}</p>;
  const { open, live, past } = arrange(data.markets, now), pos = (m: Market) => positions.find(p => p.marketId === m.id);
  const due = data.markets.flatMap(m => { const p = pos(m), c = p && collectable(m, p); return c ? [{ m, c }] : []; });
  const show = (m: Market) => <MarketView key={m.id} market={m} config={data.config} position={pos(m)} onChange={refresh} />;
  return (
    <>
      {due.length > 0 && <section aria-label="Ready to collect"><h2>Ready to collect</h2><ul>{due.map(({ m, c }) => <li key={m.id}><Link href={`/m/${m.id}`}>{m.a.label} vs {m.b.label}: {usdc(c.amount)} USDC</Link></li>)}</ul></section>}
      {open && show(open)}
      {live && show(live)}
      {!open && !live && <p>No market is running right now. The next one opens soon.</p>}
      {past[0] && <p>Last market: <Link href={`/m/${past[0].id}`}>{past[0].a.label} vs {past[0].b.label}</Link></p>}
    </>
  );
}

export function MarketPage({ id }: { id: string }) {
  const { data, error, positions, refresh } = useTug();
  if (!data) return <p role="status">{error ?? 'Loading…'}</p>;
  const m = data.markets.find(x => x.id === id);
  return m ? <MarketView market={m} config={data.config} position={positions.find(p => p.marketId === id)} onChange={refresh} detail /> : <p>There is no market #{id}. <Link href="/">See the current market</Link></p>;
}
