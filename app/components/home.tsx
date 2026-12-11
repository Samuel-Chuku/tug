'use client';
import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { arrange, betStatus, myBets, result, usdc, when } from '../lib/market.ts';
import type { Config, Market, Position } from '../lib/tug.ts';
import { useApi, useNow } from './hooks.ts';
import { HowItWorks } from './how-it-works.tsx';
import { MarketView } from './market-view.tsx';

export function useTug() {
  const { publicKey } = useWallet();
  const all = useApi<{ markets: Market[]; config: Config }>('/api/markets', 15_000);
  const mine = useApi<{ positions: Position[] }>(publicKey ? `/api/positions?owner=${publicKey.toBase58()}` : undefined, 30_000);
  const positions = publicKey ? mine.data?.positions ?? [] : [];
  return { ...all, positions, connected: !!publicKey, betsLoaded: !!mine.data, betsError: mine.error, refresh: () => { void all.reload(); void mine.reload(); } };
}

export function Home() {
  const tug = useTug(), now = useNow();
  return (
    <>
      {tug.data && now > 0 ? <Markets {...tug} markets={tug.data.markets} config={tug.data.config} now={now} /> : <p role="status">{tug.error ?? 'Loading markets…'}</p>}
      <HowItWorks config={tug.data?.config} />
    </>
  );
}

type MarketsProps = Pick<ReturnType<typeof useTug>, 'positions' | 'connected' | 'betsLoaded' | 'betsError' | 'refresh'> & { markets: Market[]; config: Config; now: number };

function Markets({ markets, config, now, positions, connected, betsLoaded, betsError, refresh }: MarketsProps) {
  const { open, live, past } = arrange(markets, now), bets = myBets(markets, positions), due = bets.filter(b => b.due);
  const show = (m: Market) => <MarketView key={m.id} market={m} config={config} position={positions.find(p => p.marketId === m.id)} onChange={refresh} />;
  return (
    <>
      {due.length > 0 && <p><a href="#your-bets">You have {due.length === 1 ? '1 bet' : `${due.length} bets`} to collect</a></p>}
      {open && show(open)}
      {live && show(live)}
      {!open && !live && <p>No market is running right now. The next one opens soon.</p>}
      {connected && (
        <section id="your-bets" aria-labelledby="your-bets-title">
          <h2 id="your-bets-title">Your bets</h2>
          {bets.length > 0
            ? <ul>{bets.map(({ m, p }) => <li key={m.id}><Link href={`/m/${m.id}`}>{m.a.label} vs {m.b.label}</Link>: {usdc(p.amount)} USDC on {p.side === 0 ? m.a.label : m.b.label}. {betStatus(m, p, now, config)}.</li>)}</ul>
            : <p role="status">{betsLoaded ? 'You have not placed a bet yet.' : betsError ?? 'Loading your bets…'}</p>}
        </section>
      )}
      {past.length > 0 && (
        <section aria-labelledby="past-title">
          <h2 id="past-title">Past markets</h2>
          <ul>{past.slice(0, 12).map(m => <li key={m.id}><Link href={`/m/${m.id}`}>{m.a.label} vs {m.b.label}</Link>, ended {when(m.endTs)}. {result(m, now, config.toleranceS)}.</li>)}</ul>
          <p>Open a market to see its price proofs and check the result yourself.</p>
        </section>
      )}
    </>
  );
}

export function MarketPage({ id }: { id: string }) {
  const { data, error, positions, refresh } = useTug();
  if (!data) return <p role="status">{error ?? 'Loading…'}</p>;
  const m = data.markets.find(x => x.id === id);
  return m ? <MarketView market={m} config={data.config} position={positions.find(p => p.marketId === id)} onChange={refresh} detail /> : <p>There is no market #{id}. <Link href="/">See the current market</Link></p>;
}
