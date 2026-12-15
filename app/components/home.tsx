'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { arrange, betStatus, collectable, result, usdc } from '../lib/market.ts';
import type { Prices } from '../lib/server.ts';
import { isQuick, type Config, type Market, type Position } from '../lib/tug.ts';
import { Hero, QuickStatus, TryFlow } from './try.tsx';
import { TamperCard } from './tamper.tsx';
import { BetCard, CollectButton } from './bet.tsx';
import { useApi, useNow } from './hooks.ts';
import { LineupCard } from './lineup.tsx';
import type { Bet } from '../lib/bets.ts';
import { BettorsCard, Claimed, HowItWorksCard, TimelineCard, YourBetsCard } from './market-view.tsx';
import { PastMarketsCard } from './past.tsx';
import { StatTiles } from './stats.tsx';
import { RaceCard } from './race.tsx';
import type { Race } from '../lib/race.ts';
import { RopeCard, type Proofs } from './rope.tsx';
import { Badge, Card } from './ui.tsx';
import { VerifyCard } from './verify.tsx';

export type Initial = { markets: Market[]; config: Config; now: number };

export function useTug(initial?: Initial, everyMs = 15_000) {
  const { publicKey } = useWallet();
  const all = useApi<{ markets: Market[]; config: Config }>('/api/markets', everyMs, initial && { markets: initial.markets, config: initial.config });
  const mine = useApi<{ positions: Position[] }>(publicKey ? `/api/positions?owner=${publicKey.toBase58()}` : undefined, 30_000);
  const positions = publicKey ? mine.data?.positions ?? [] : [];
  return { ...all, positions, connected: !!publicKey, betsLoaded: !!mine.data, betsError: mine.error, refresh: () => { void all.reload(); void mine.reload(); } };
}

const usePrices = (m?: Market) => useApi<Prices>(m ? `/api/prices?market=${m.id}` : undefined, 60_000);
const useRace = (m?: Market) => useApi<Race>(m && m.openTs ? `/api/race?market=${m.id}` : undefined, 300_000);
const useProofs = (m?: Market) => useApi<Proofs>(m && (m.openTs || m.state !== 0) ? `/api/snapshots?market=${m.id}` : undefined, 60_000);

function Loading({ error }: { error?: string }) {
  return <Card icon="rope" title="Today's tug"><p className={error ? 'tg-error' : 'tg-muted'} role="status">{error ? `Couldn't reach Solana devnet. Your funds are unaffected. Retrying shortly. (${error})` : 'Reading markets from Solana devnet…'}</p></Card>;
}

export function Home({ initial }: { initial?: Initial }) {
  const tug = useTug(initial), now = useNow(initial?.now);
  // Quick tugs live on their own pages; the home page shows the scheduled 6-hour markets.
  const { open, live, past } = tug.data && now ? arrange(tug.data.markets.filter(m => !isQuick(m)), now) : { open: undefined, live: undefined, past: [] };
  const shown = live ?? open ?? past[0];
  const prices = usePrices(shown), proofs = useProofs(shown), race = useRace(shown);
  if (!tug.data || !now) return <><Hero markets={[]} now={now} /><Loading error={tug.error} /></>;
  const { config, markets } = tug.data, pos = (m?: Market) => m && tug.positions.find(p => p.marketId === m.id);
  return (
    <>
      <Hero markets={markets} now={now} />
      <StatTiles markets={markets.filter(m => !isQuick(m))} live={live} open={open} now={now} />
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

export function MarketPage({ id, initial, market }: { id: string; initial?: Initial; market?: Market }) {
  // A quick tug changes every few seconds, so its page looks more often.
  const quick = market ? isQuick(market) : false;
  const tug = useTug(initial, quick ? 4_000 : 15_000), now = useNow(initial?.now);
  const m = tug.data?.markets.find(x => x.id === id) ?? market;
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
      {isQuick(m) && <QuickStatus m={m} now={now} />}
      {p && !due && BigInt(p.amount) > 0n && !(m.state === 0 && now < m.lockTs) && (
        <BetBar m={m} p={p} now={now} config={config} />
      )}
      <RopeCard m={m} config={config} now={now} prices={prices.data} pricesError={prices.error} proofs={proofs.data} title={`${m.a.label} vs ${m.b.label}`} />
      {m.state === 0 && now < m.lockTs && <BetCard m={m} config={config} position={p} now={now} onChange={tug.refresh} />}
      <RaceCard m={m} race={race.data} error={race.error} proofs={proofs.data} now={now} />
      <div id="verify" className="tg-verify-pair"><VerifyCard m={m} proofs={proofs.data} />{m.openTs > 0 && <TamperCard m={m} />}</div>
      <div className="tg-grid">
        <LineupCard m={m} prices={prices.data} race={race.data} error={prices.error} />
        <TimelineCard m={m} proofs={proofs.data} toleranceS={config.toleranceS} now={now} />
      </div>
      <BettorsCard m={m} bets={bets.data?.bets} error={bets.error} />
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
  const { open, live, past } = arrange(tug.data.markets.filter(m => !isQuick(m)), now);
  return (
    <>
      <StatTiles markets={tug.data.markets} live={live} open={open} now={now} />
      <PastMarketsCard past={past} config={tug.data.config} now={now} positions={tug.positions} full />
    </>
  );
}

/** /try: the judge entry point, then the last few quick tugs and how each ended. */
export function QuickPage({ initial, limit }: { initial?: Initial; limit: number }) {
  const tug = useTug(initial, 5_000), now = useNow(initial?.now);
  const markets = tug.data?.markets ?? [], recent = markets.filter(isQuick).sort((a, b) => b.lockTs - a.lockTs).slice(0, 6);
  const outcome = (m: Market) => {
    if (now < m.lockTs) return <span className="tg-small">Taking bets</span>;
    if (m.state === 0) return <span className="tg-small">{now < m.endTs ? 'Racing' : 'Settling'}</span>;
    if (m.winner === 0 || m.winner === 1) return <span className="tg-row tg-nowrap"><Badge side={m.winner} /><span className="tg-small">{m.winner === 0 ? m.a.label : m.b.label} won</span></span>;
    return <span className="tg-small tg-muted">Refunded</span>;
  };
  return (
    <>
      <TryFlow markets={markets} now={now} limit={limit} />
      <Card icon="list" title="Recent quick tugs" sub="Each one settled by proven CoinGecko prices. Open any of them to run Verify yourself.">
        {!recent.length ? <div className="tg-well tg-empty"><b>No quick tugs yet</b><p>Start the first one above.</p></div> : (
          <table className="tg-table tg-try-table">
            <thead><tr><th>Match-up</th><th>Bets closed</th><th>Result</th><th><span className="tg-sr">Open</span></th></tr></thead>
            <tbody>{recent.map(m => (
              <tr key={m.id}>
                <td>{m.a.label} <span className="tg-faint">vs</span> {m.b.label}</td>
                <td className="tg-mono tg-small">{new Date(m.lockTs * 1000).toISOString().slice(11, 16)} UTC</td>
                <td>{outcome(m)}</td>
                <td><Link className="tg-link tg-small" href={`/m/${m.id}`}>{m.state === 0 ? 'Watch →' : 'View and verify →'}</Link></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </>
  );
}

/** A slim reminder of your bet on this market. "Show" opens the status, payout and the market's times. */
function BetBar({ m, p, now, config }: { m: Market; p: Position; now: number; config: Config }) {
  const [open, setOpen] = useState(false), t = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16);
  return (
    <section className="tg-card tg-betbar" aria-label="Your bet">
      <div className="tg-betbar-row">
        <Badge side={p.side} />
        <span><b>Your bet</b> · {usdc(p.amount)} USDC on {p.side === 0 ? m.a.label : m.b.label}</span>
        {p.claimed && <Claimed m={m} p={p} />}
        <button type="button" className="tg-btn tg-btn-2 tg-btn-xs" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide ▴' : 'Show ▾'}</button>
      </div>
      {open && (
        <div className="tg-betbar-more tg-small">
          <p>{betStatus(m, p, now, config)}.</p>
          <p className="tg-mono">Market #{m.id} · {m.a.label} vs {m.b.label} · bets closed {t(m.lockTs)} · final prices {t(m.endTs)} UTC</p>
          <Link className="tg-link" href="/bets">All your bets →</Link>
        </div>
      )}
    </section>
  );
}
