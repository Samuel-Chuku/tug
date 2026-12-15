'use client';
/** Cards shared by the home and market pages: line-ups, timeline, your bets, past markets, how it works. */
import Link from 'next/link';
import { betStatus, collectable, myBets, payout, percent, phase, result, usdc, when } from '../lib/market.ts';
import { useEffect, useState } from 'react';
import { PublicKey } from '@solana/web3.js';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { positionPda } from '../lib/tug.ts';
import { useApi } from './hooks.ts';
import type { Bet } from '../lib/bets.ts';
import type { Snapshot } from '../lib/server.ts';
import type { Config, Market, Position } from '../lib/tug.ts';
import { CollectButton } from './bet.tsx';
import { hhmm, type Proofs } from './rope.tsx';
import { Ext } from './icons.tsx';
import { Badge, Card, Chip, ProofPill, short, solscan } from './ui.tsx';

/** How this market ran (components.md §13). */
export function TimelineCard({ m, proofs, toleranceS, now }: { m: Market; proofs?: Proofs; toleranceS: number; now: number }) {
  const snap = (k: Snapshot['kind']) => proofs?.snapshots.find(s => s.kind === k);
  const step = (cls: string, title: string, detail: React.ReactNode, ts?: number, tx?: string) => (
    <li className={cls}><b>{title}</b><p>{detail}</p>{ts ? <p className="tg-mono tg-small tg-faint">{when(ts)}</p> : null}{tx && <ProofPill small tx={tx} />}</li>
  );
  const at = phase(m, now, toleranceS), open = snap('open'), close = snap('close');
  return (
    <Card icon="flag" title="How this market ran">
      <ol className="tg-timeline">
        {step('', 'Baskets committed', `${m.a.label} vs ${m.b.label}: 10 coins each, weights fixed on Solana.`)}
        {step('', 'Bets closed', `${usdc(BigInt(m.poolA) + BigInt(m.poolB))} USDC in the pool.`, m.lockTs)}
        {m.openTs ? step(open ? 'proven' : '', 'Starting prices proven', open ? `Signed by attestor ${open.attestor.slice(0, 8)}…${open.attestor.slice(-4)}.` : 'Recorded on Solana.', m.openTs, open?.tx)
          : step(m.state === 0 && at !== 'refunding' ? 'pending' : 'void', 'Starting prices', m.state === 0 && at !== 'refunding' ? 'Being proven.' : 'Never taken.')}
        {m.closeTs ? step(close ? 'proven' : '', 'Final prices proven', close ? `Signed by attestor ${close.attestor.slice(0, 8)}…${close.attestor.slice(-4)}.` : 'Recorded on Solana.', m.closeTs, close?.tx)
          : m.openTs ? step(m.state === 0 ? 'pending' : 'void', 'Final prices', m.state === 0 ? `Taken after ${hhmm(m.endTs)}.` : 'Never taken.') : null}
        {m.state === 0 && at === 'refunding' ? step('void', 'Refund', 'One side had no bets. The market is voided 2 hours after lock, then every bet can be refunded.')
          : m.state === 0 ? step('pending', 'Settlement', 'Anyone can settle once the final prices are in.')
          : m.state === 2 || (m.state === 3 && m.winner === 255) ? step('void', 'Voided', 'Everyone gets a refund.', undefined, proofs?.settlement?.tx)
          : step('proven', `Settled: ${m.winner === 0 ? m.a.label : m.b.label} wins`, `${percent(Number(m.rA) / 1e18)} vs ${percent(Number(m.rB) / 1e18)}.`, undefined, proofs?.settlement?.tx)}
      </ol>
    </Card>
  );
}

/** Your bets, one row per bet (Samuel, 12 Dec), newest first. The market's status and claim button sit on your newest bet in it. */
export function YourBetsCard({ markets, positions, config, now, onChange, loaded, error, limit }: { markets: Market[]; positions: Position[]; config: Config; now: number; onChange(): void; loaded: boolean; error?: string; limit?: number }) {
  const { publicKey } = useWallet();
  const mine = useApi<{ bets: (Bet & { marketId: string })[] }>(publicKey ? `/api/my-bets?owner=${publicKey.toBase58()}` : undefined, 60_000);
  const byMarket = new Map(markets.map(m => [m.id, m]));
  // Until the history loads (or if it can't), fall back to one row per market from the positions.
  const rows = mine.data?.bets.length
    ? mine.data.bets.filter(b => byMarket.has(b.marketId)).map(b => ({ key: b.tx, m: byMarket.get(b.marketId)!, side: b.side, amount: b.amount, ts: b.ts, tx: b.tx as string | undefined }))
    : myBets(markets, positions).map(({ m, p }) => ({ key: m.id, m, side: p.side, amount: p.amount, ts: 0, tx: undefined as string | undefined }));
  const shown = limit ? rows.slice(0, limit) : rows, first = new Set<string>();
  const time = (ts: number) => (ts ? `${when(ts)}` : '');
  return (
    <Card order={5} icon="list" title="Your bets" id="your-bets" sub={rows.length ? `${rows.length} ${rows.length === 1 ? 'bet' : 'bets'}, newest first` : undefined}>
      {shown.length === 0
        ? <div className="tg-well tg-empty"><b>{loaded ? 'No bets yet' : error ? 'Could not load your bets' : 'Loading your bets…'}</b><p>{error ?? 'Pick a side: if its coins do better than the other side\'s over 6 hours, you share the pool.'}</p></div>
        : <ul className="tg-list">{shown.map(r => {
          const p = positions.find(x => x.marketId === r.m.id), m = r.m, lead = !first.has(m.id);
          first.add(m.id);
          const lost = (m.state === 1 || m.state === 3) && m.winner !== 255 && r.side !== m.winner;
          const total = p && BigInt(p.amount) !== BigInt(r.amount) ? ` · part of your ${usdc(p.amount)} USDC bet` : '';
          return (
            <li key={r.key} className={lost ? 'tg-lost' : ''}>
              <Badge side={r.side} />
              <div className="tg-list-main">
                <Link href={`/m/${m.id}`}>{m.a.label} vs {m.b.label}</Link>
                <span>#{m.id} · {usdc(r.amount)} USDC on {r.side === 0 ? m.a.label : m.b.label}{r.ts ? ` · ${time(r.ts)}` : ''}{total}</span>
                {lead && p && <span>{betStatus(m, p, now, config)}</span>}
              </div>
              {lead && p ? (collectable(m, p) ? <CollectButton m={m} position={p} onChange={onChange} small /> : lost ? <span className="tg-small">Lost</span> : p.claimed ? <Claimed m={m} p={p} /> : m.state === 0 ? <Chip kind="est">Running</Chip> : null) : null}
              {r.tx && <a className="tg-link tg-small" href={solscan(r.tx)} target="_blank" rel="noopener" aria-label={`Bet transaction ${short(r.tx)} on Solscan`}><Ext /></a>}
            </li>
          );
        })}</ul>}
      {limit && rows.length > 0 && <Link href="/bets" className="tg-btn tg-btn-2 tg-btn-sm tg-btn-full" style={{ marginTop: 'var(--tg-s-3)' }}>{rows.length > limit ? `See all ${rows.length} bets` : 'See all bets'}</Link>}
    </Card>
  );
}

export function HowItWorksCard({ config }: { config?: Config }) {
  const fee = config ? `${config.feeBps / 100}%` : '2%';
  const rows: [string, string][] = [
    ['Pick a side', 'Two baskets of 10 coins from CoinGecko categories, such as AI Agents and Gaming. Back the one you think does better over 6 hours, even if both fall.'],
    ['Prices get proven', 'Starting and final prices come from CoinGecko, proven with Reclaim and checked by the Solana program.'],
    ['Winners share the pool', `The winning side splits the pool by bet size, minus ${fee}. Everyone is refunded if one side has no bets, the returns tie within 0.01%, or a proof is late. Anyone can verify the result.`],
  ];
  return (
    <Card order={6} icon="flag" title="How it works" id="how-it-works">
      <ol className="tg-list tg-how">{rows.map(([t, d], i) => <li key={t}><span className="tg-num-box">{i + 1}</span><div><b>{t}</b><p>{d}</p></div></li>)}</ol>
      <Link className="tg-btn tg-btn-2 tg-btn-sm tg-how-more" href="/how-it-works">Read the full guide →</Link>
    </Card>
  );
}

/** Everyone who bet on this market, newest first, six at a time (Samuel, 12 Dec). */
export function BettorsCard({ m, bets, error }: { m: Market; bets?: Bet[]; error?: string }) {
  const [page, setPage] = useState(0), per = 8, pages = Math.max(1, Math.ceil((bets?.length ?? 0) / per)), rows = bets?.slice(page * per, page * per + per) ?? [];
  const label = (n: number) => (n === 0 ? m.a.label : m.b.label);
  const time = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16) + ' UTC';
  const amt = (a: string) => (Number(a) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <Card icon="list" title="Bets on this market" sub={bets ? `${bets.length} ${bets.length === 1 ? 'bet' : 'bets'}, newest first. Each links to its Solana transaction.` : 'Reading bets from Solana…'}>
      {error && !bets && <p className="tg-error">Couldn&apos;t read the bets from Solana devnet. Retrying shortly.</p>}
      {bets && bets.length === 0 && <div className="tg-well tg-empty"><b>No bets yet</b><p>Bets appear here as soon as they land on Solana.</p></div>}
      {rows.length > 0 && (
        <table className="tg-table tg-bets">
          <thead><tr><th>Side</th><th>Wallet</th><th className="tg-bets-time">Time</th><th>Amount</th><th><span className="tg-sr">Transaction</span></th></tr></thead>
          <tbody>{rows.map(b => (
            <tr key={b.tx + b.owner}>
              <td><span className="tg-row tg-nowrap"><Badge side={b.side} /><span className="tg-bets-side">{label(b.side)}</span></span></td>
              <td><span className="tg-mono tg-small" title={b.owner}>{short(b.owner)}</span>{b.team && <span className="tg-bets-team"><span className="tg-hatch-sq" aria-hidden="true" />team</span>}</td>
              <td className="tg-mono tg-small tg-bets-time">{time(b.ts)}</td>
              <td className="tg-mono"><b>{amt(b.amount)}</b> <span className="tg-faint">USDC</span></td>
              <td><a className="tg-link" href={solscan(b.tx)} target="_blank" rel="noopener" aria-label={`Transaction ${short(b.tx)} on Solscan`}><Ext /></a></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {bets && bets.length > per && (
        <div className="tg-bets-foot">
          <span className="tg-mono tg-small tg-muted">{page * per + 1}–{Math.min(bets.length, page * per + per)} of {bets.length}</span>
          <span className="tg-row"><button type="button" className="tg-btn tg-btn-2 tg-btn-xs" disabled={page === 0} onClick={() => setPage(page - 1)}>← Newer</button><button type="button" className="tg-btn tg-btn-2 tg-btn-xs" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Older →</button></span>
        </div>
      )}
    </Card>
  );
}

/** "✓ Claimed 70.79 USDC · Payout transaction": the payout, and the newest transaction on this bet's account (the claim or refund). */
export function Claimed({ m, p }: { m: Market; p: Position }) {
  const { connection } = useConnection(), { publicKey } = useWallet();
  const [tx, setTx] = useState<string>();
  useEffect(() => {
    if (!publicKey) return;
    let live = true;
    connection.getSignaturesForAddress(positionPda(new PublicKey(m.address), publicKey), { limit: 1 }, 'confirmed')
      .then(s => { if (live && s[0]) setTx(s[0].signature); }).catch(() => {});
    return () => { live = false; };
  }, [connection, publicKey, m.address]);
  const refund = m.state === 2 || (m.state === 3 && m.winner === 255);
  return (
    <span className="tg-claimed">
      <b className={`tg-claimed-pill tg-claimed-${refund ? 'refund' : p.side === 0 ? 'a' : 'b'}`}>✓ {refund ? 'Refunded' : 'Claimed'} {usdc(payout(m, p))} USDC</b>
      {tx && <a className="tg-link tg-small" href={solscan(tx)} target="_blank" rel="noopener">{refund ? 'Refund' : 'Payout'} transaction <Ext /></a>}
    </span>
  );
}
