'use client';
/** Cards shared by the home and market pages: line-ups, timeline, your bets, past markets, how it works. */
import Link from 'next/link';
import { betStatus, collectable, myBets, percent, phase, result, usdc, when } from '../lib/market.ts';
import { useState } from 'react';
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
        {m.state === 0 ? step('pending', 'Settlement', 'Anyone can settle once the final prices are in.')
          : m.state === 2 || (m.state === 3 && m.winner === 255) ? step('void', 'Voided', 'Everyone gets a refund.', undefined, proofs?.settlement?.tx)
          : step('proven', `Settled: ${m.winner === 0 ? m.a.label : m.b.label} wins`, `${percent(Number(m.rA) / 1e18)} vs ${percent(Number(m.rB) / 1e18)}.`, undefined, proofs?.settlement?.tx)}
      </ol>
    </Card>
  );
}

export function YourBetsCard({ markets, positions, config, now, onChange, loaded, error, limit }: { markets: Market[]; positions: Position[]; config: Config; now: number; onChange(): void; loaded: boolean; error?: string; limit?: number }) {
  const all = myBets(markets, positions), bets = limit ? all.slice(0, limit) : all;
  return (
    <Card order={5} icon="list" title="Your bets" id="your-bets">
      {bets.length === 0
        ? <div className="tg-well tg-empty"><b>{loaded ? 'No bets yet' : error ? 'Could not load your bets' : 'Loading your bets…'}</b><p>{error ?? 'Pick a side: if its coins do better than the other side\'s over 6 hours, you share the pool.'}</p></div>
        : <ul className="tg-list">{bets.map(({ m, p }) => {
          const lost = (m.state === 1 || m.state === 3) && m.winner !== 255 && p.side !== m.winner;
          return (
            <li key={m.id} className={lost ? 'tg-lost' : ''}>
              <Badge side={p.side} />
              <div className="tg-list-main"><Link href={`/m/${m.id}`}>{m.a.label} vs {m.b.label}</Link><span>#{m.id} · {usdc(p.amount)} USDC · {betStatus(m, p, now, config)}</span></div>
              {collectable(m, p) ? <CollectButton m={m} position={p} onChange={onChange} small /> : lost ? <span className="tg-small">Lost</span> : p.claimed ? <span className="tg-small tg-muted">{m.state === 2 ? 'Refunded' : 'Claimed'} ✓</span> : m.state === 0 ? <Chip kind="est">Running</Chip> : null}
            </li>
          );
        })}</ul>}
      {limit && all.length > 0 && <Link href="/bets" className="tg-btn tg-btn-2 tg-btn-sm tg-btn-full" style={{ marginTop: 'var(--tg-s-3)' }}>{all.length > limit ? `See all ${all.length} bets` : 'See all bets'}</Link>}
    </Card>
  );
}

export function PastMarketsCard({ past, config, now }: { past: Market[]; config: Config; now: number }) {
  return (
    <Card icon="flag" title="Past markets" id="past-markets" sub="Every result was settled from proven CoinGecko prices. Open one to check it yourself.">
      {past.length === 0 ? <div className="tg-well tg-empty"><b>No settled markets yet</b><p>The first proven result will appear here.</p></div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="tg-table">
            <thead><tr><th className="tg-caps">Market</th><th className="tg-caps">Duel</th><th className="tg-caps">Returns</th><th className="tg-caps">Pool</th><th className="tg-caps">Result</th></tr></thead>
            <tbody>{past.slice(0, 12).map(m => {
              const won = (m.state === 1 || m.state === 3) && m.winner !== 255, gone = m.state === 2 || (m.state === 3 && m.winner === 255);
              const w = (n: 0 | 1) => (won && m.winner !== n ? 'tg-faint' : '');
              return (
                <tr key={m.id}>
                  <td className="tg-mono tg-small"><Link className="tg-link" href={`/m/${m.id}`}>#{m.id}</Link><br /><span className="tg-faint">{when(m.lockTs).replace(' UTC', '')}–{hhmm(m.endTs)}</span></td>
                  <td><span className="tg-row" style={{ flexWrap: 'nowrap' }}><Badge side={0} /><span className={w(0)}>{m.a.label}</span><span className="tg-faint tg-small">vs</span><span className={w(1)}>{m.b.label}</span><Badge side={1} /></span></td>
                  <td className="tg-mono">{m.closeTs ? `${percent(Number(m.rA) / 1e18)} / ${percent(Number(m.rB) / 1e18)}` : '·'}</td>
                  <td className="tg-mono">{usdc(BigInt(m.poolA) + BigInt(m.poolB))}</td>
                  <td>{won ? <span className="tg-row" style={{ justifyContent: 'flex-end' }}><Badge side={m.winner as 0 | 1} /><Link className="tg-link tg-small" href={`/m/${m.id}`}>Verify →</Link></span> : gone ? <Chip kind="void">Void</Chip> : <span className="tg-small tg-muted">{result(m, now, config.toleranceS)}</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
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
    </Card>
  );
}

/** Everyone who bet on this market, newest first, six at a time (Samuel, 12 Dec). */
export function BettorsCard({ m, bets, error }: { m: Market; bets?: Bet[]; error?: string }) {
  const [page, setPage] = useState(0), per = 6, pages = Math.max(1, Math.ceil((bets?.length ?? 0) / per)), rows = bets?.slice(page * per, page * per + per) ?? [];
  const label = (n: number) => (n === 0 ? m.a.label : m.b.label);
  const time = (ts: number) => new Date(ts * 1000).toISOString().slice(5, 16).replace('T', ' ').replace(/^(\d\d)-(\d\d)/, (_, mo, d) => `${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(mo) - 1]},`) + ' UTC';
  return (
    <Card icon="list" title="Bets on this market" sub={bets ? `${bets.length} ${bets.length === 1 ? 'bet' : 'bets'}, newest first. Each one links to its transaction.` : 'Reading bets from Solana…'}
      right={bets && bets.length > per && <span className="tg-row"><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button></span>}>
      {error && !bets && <p className="tg-error">Couldn&apos;t read the bets from Solana devnet. Retrying shortly.</p>}
      {bets && bets.length === 0 && <div className="tg-well tg-empty"><b>No bets yet</b><p>Bets appear here as soon as they land on Solana.</p></div>}
      {rows.length > 0 && <ul className="tg-list">{rows.map(b => (
        <li key={b.tx + b.owner}>
          <Badge side={b.side} />
          <div className="tg-list-main">
            <b><span className="tg-mono" title={b.owner}>{short(b.owner)}</span> backed {label(b.side)}</b>
            <span>{time(b.ts)}{b.team && <> · <span className="tg-hatch-sq" aria-hidden="true" />team starter bet</>}</span>
          </div>
          <span className="tg-mono" style={{ fontWeight: 600 }}>{(Number(b.amount) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC</span>
          <a className="tg-link tg-small" href={solscan(b.tx)} target="_blank" rel="noopener" aria-label={`Transaction ${short(b.tx)} on Solscan`}><Ext /></a>
        </li>
      ))}</ul>}
      {bets && bets.length > per && <p className="tg-note tg-mono">{page * per + 1}–{Math.min(bets.length, page * per + per)} of {bets.length}</p>}
    </Card>
  );
}
