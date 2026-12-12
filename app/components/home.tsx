'use client';
import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { arrange, collectable, usdc } from '../lib/market.ts';
import type { Prices } from '../lib/server.ts';
import type { Config, Market, Position } from '../lib/tug.ts';
import { BetCard, CollectButton } from './bet.tsx';
import { useApi, useNow } from './hooks.ts';
import { LineupCard } from './lineup.tsx';
import type { Bet } from '../lib/bets.ts';
import { BettorsCard, HowItWorksCard, TimelineCard, YourBetsCard } from './market-view.tsx';
import { PastMarketsCard } from './past.tsx';
import { StatTiles } from './stats.tsx';
import { RaceCard } from './race.tsx';
import type { Race } from '../lib/race.ts';
import { RopeCard, type Proofs } from './rope.tsx';
import { Card } from './ui.tsx';
import { VerifyCard } from './verify.tsx';

export function useTug() {
  const { publicKey } = useWallet();
  const all = useApi<{ markets: Market[]; config: Config }>('/api/markets', 15_000);
  const mine = useApi<{ positions: Position[] }>(publicKey ? `/api/positions?owner=${publicKey.toBase58()}` : undefined, 30_000);
  const positions = publicKey ? mine.data?.positions ?? [] : [];
  return { ...all, positions, connected: !!publicKey, betsLoaded: !!mine.data, betsError: mine.error, refresh: () => { void all.reload(); void mine.reload(); } };
}

const usePrices = (m?: Market) => useApi<Prices>(m ? `/api/prices?market=${m.id}` : undefined, 60_000);
const useRace = (m?: Market) => useApi<Race>(m && m.openTs ? `/api/race?market=${m.id}` : undefined, 300_000);
const useProofs = (m?: Market) => useApi<Proofs>(m && (m.openTs || m.state !== 0) ? `/api/snapshots?market=${m.id}` : undefined, 60_000);

function Loading({ error }: { error?: string }) {
  return <Card icon="rope" title="Today's tug"><p className={error ? 'tg-error' : 'tg-muted'} role="status">{error ? `Couldn't reach Solana devnet. Your funds are unaffected. Retrying shortly. (${error})` : 'Loading markets…'}</p></Card>;
}

export function Home() {
  const tug = useTug(), now = useNow();
  const { open, live, past } = tug.data && now ? arrange(tug.data.markets, now) : { open: undefined, live: undefined, past: [] };
  const shown = live ?? open ?? past[0];
  const prices = usePrices(shown), proofs = useProofs(shown), race = useRace(shown);
  if (!tug.data || !now) return <Loading error={tug.error} />;
  const { config, markets } = tug.data, pos = (m?: Market) => m && tug.positions.find(p => p.marketId === m.id);
  return (
    <>
      <StatTiles markets={markets} live={live} open={open} now={now} />
      <div className="tg-grid">
        <div className="tg-col">
          {shown ? <RopeCard m={shown} config={config} now={now} prices={prices.data} pricesError={prices.error} proofs={proofs.data} title={shown === live ? "Today's tug" : shown === open ? 'Next tug' : 'Last tug'} />
            : <Card icon="rope" title="Today's tug"><div className="tg-well tg-empty"><b>No market yet</b><p>The next market opens soon.</p></div></Card>}
          {shown && <RaceCard m={shown} race={race.data} error={race.error} proofs={proofs.data} now={now} />}
          {shown && <LineupCard m={shown} prices={prices.data} race={race.data} error={prices.error} />}
        </div>
        <div className="tg-col">
          <BetCard m={open} config={config} position={pos(open)} now={now} onChange={tug.refresh} racing={shown} />
          {tug.connected && <YourBetsCard markets={markets} positions={tug.positions} config={config} now={now} onChange={tug.refresh} loaded={tug.betsLoaded} error={tug.betsError} limit={3} />}
          <HowItWorksCard config={config} />
        </div>
      </div>
      <PastMarketsCard past={past} config={config} now={now} positions={tug.positions} />
    </>
  );
}

export function MarketPage({ id }: { id: string }) {
  const tug = useTug(), now = useNow();
  const m = tug.data?.markets.find(x => x.id === id);
  const prices = usePrices(m), proofs = useProofs(m), race = useRace(m), bets = useApi<{ bets: Bet[] }>(m ? `/api/bets?market=${m.id}` : undefined, 60_000);
  if (!tug.data || !now) return <Loading error={tug.error} />;
  if (!m) return <Card icon="flag" title={`Market #${id}`}><div className="tg-well tg-empty"><b>There is no market #{id}</b><p><Link className="tg-link" href="/">See today&apos;s market</Link></p></div></Card>;
  const { config } = tug.data, p = tug.positions.find(x => x.marketId === id), due = p && collectable(m, p);
  return (
    <>
      {p && due && (
        <Card icon="bet" title={due.kind === 'claim' ? `You won ${usdc(due.amount)} USDC` : `Your refund: ${usdc(due.amount)} USDC`} sub={`Your bet: ${usdc(p.amount)} USDC on ${p.side === 0 ? m.a.label : m.b.label}`}>
          <CollectButton m={m} position={p} onChange={tug.refresh} />
        </Card>
      )}
      <RopeCard m={m} config={config} now={now} prices={prices.data} pricesError={prices.error} proofs={proofs.data} title={`${m.a.label} vs ${m.b.label}`} />
      <RaceCard m={m} race={race.data} error={race.error} proofs={proofs.data} now={now} />
      {m.state === 0 && now < m.lockTs && <BetCard m={m} config={config} position={p} now={now} onChange={tug.refresh} />}
      <div id="verify"><VerifyCard m={m} proofs={proofs.data} /></div>
      <div className="tg-grid">
        <LineupCard m={m} prices={prices.data} race={race.data} error={prices.error} />
        <div className="tg-col">
          <TimelineCard m={m} proofs={proofs.data} toleranceS={config.toleranceS} now={now} />
          <BettorsCard m={m} bets={bets.data?.bets} error={bets.error} />
        </div>
      </div>
    </>
  );
}

/** All of the connected wallet's bets (linked from "Your bets"). */
export function BetsPage() {
  const tug = useTug(), now = useNow();
  if (!tug.data || !now) return <Loading error={tug.error} />;
  if (!tug.connected) return <Card icon="list" title="Your bets"><div className="tg-well tg-empty"><b>Connect a wallet</b><p>Your bets on every market appear here once your wallet is connected.</p></div></Card>;
  return <YourBetsCard markets={tug.data.markets} positions={tug.positions} config={tug.data.config} now={now} onChange={tug.refresh} loaded={tug.betsLoaded} error={tug.betsError} />;
}

/** Every finished market, for /markets. */
export function MarketsPage() {
  const tug = useTug(), now = useNow();
  if (!tug.data || !now) return <Loading error={tug.error} />;
  const { open, live, past } = arrange(tug.data.markets, now);
  return (
    <>
      <StatTiles markets={tug.data.markets} live={live} open={open} now={now} />
      <PastMarketsCard past={past} config={tug.data.config} now={now} positions={tug.positions} full />
    </>
  );
}
