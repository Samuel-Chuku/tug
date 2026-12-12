'use client';
/** Past markets with expandable rows (components.md §15): race, both line-ups and the result inside each row. */
import { useState } from 'react';
import Link from 'next/link';
import { percent, result, usdc, when } from '../lib/market.ts';
import type { Race } from '../lib/race.ts';
import type { Prices } from '../lib/server.ts';
import type { Config, Market, Position } from '../lib/tug.ts';
import { useApi } from './hooks.ts';
import { coinsOf, Pack } from './lineup.tsx';
import { RacePlot } from './race.tsx';
import { hhmm, type Proofs } from './rope.tsx';
import { Badge, Card, Chip, ProofPill } from './ui.tsx';

const won = (m: Market) => (m.state === 1 || m.state === 3) && m.winner !== 255;
const voided = (m: Market) => m.state === 2 || (m.state === 3 && m.winner === 255);

/** `full` is the /markets page: every market, 12 per page. Home shows the latest 6 and links there. */
export function PastMarketsCard({ past, config, now, positions, full }: { past: Market[]; config: Config; now: number; positions: Position[]; full?: boolean }) {
  const [open, setOpen] = useState<string>(), [mine, setMine] = useState(false), [page, setPage] = useState(0);
  const all = mine ? past.filter(m => positions.some(p => p.marketId === m.id)) : past, per = full ? 12 : 6, pages = Math.max(1, Math.ceil(all.length / per));
  const at = Math.min(page, pages - 1), rows = all.slice(at * per, at * per + per);
  const pick = (v: boolean) => { setMine(v); setPage(0); };
  return (
    <Card icon="flag" title="Past markets" id="past-markets" sub="Every result was settled from proven CoinGecko prices. Open a row to see how it played out."
      right={<div className="tg-seg" role="group" aria-label="Which markets">{[['ALL', false], ['YOUR MARKETS', true]].map(([l, v]) => <button key={String(l)} type="button" aria-pressed={mine === v} onClick={() => pick(v as boolean)}>{l}</button>)}</div>}>
      {rows.length === 0 ? (
        <div className="tg-well tg-empty"><b>{mine ? 'None of your markets have finished yet' : 'No settled markets yet'}</b><p>{mine ? 'Markets you bet on appear here once betting closes.' : 'The first proven result will appear here.'}</p></div>
      ) : (
        <div className="tg-past" role="table" aria-label="Past markets">
          <div className="tg-past-row tg-past-head tg-caps" role="row"><span role="columnheader" /><span role="columnheader">Market</span><span role="columnheader">Duel</span><span role="columnheader" className="tg-hide-sm">Returns</span><span role="columnheader" className="tg-hide-sm">Pool</span><span role="columnheader">Result</span></div>
          {rows.map(m => {
            const isOpen = open === m.id, w = (n: 0 | 1) => (won(m) && m.winner !== n ? 'tg-faint' : '');
            return (
              <div key={m.id} className={`tg-past-item${isOpen ? ' is-open' : ''}`} role="rowgroup">
                <button type="button" className="tg-past-row" role="row" aria-expanded={isOpen} aria-controls={`past-${m.id}`} onClick={() => setOpen(isOpen ? undefined : m.id)}>
                  <span role="cell"><span className="tg-chev" aria-hidden="true"><svg viewBox="0 0 12 12" width="12" height="12" style={{ transform: isOpen ? 'rotate(180deg)' : undefined }}><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></span></span>
                  <span role="cell" className="tg-mono tg-small">#{m.id}<br /><span className="tg-faint">{when(m.lockTs).replace(' UTC', '')}–{hhmm(m.endTs)}</span></span>
                  <span role="cell" className="tg-row tg-past-duel"><Badge side={0} /><span className={w(0)}>{m.a.label}</span><span className="tg-faint tg-small">vs</span><span className={w(1)}>{m.b.label}</span><Badge side={1} /></span>
                  <span role="cell" className="tg-mono tg-hide-sm">{m.closeTs ? `${percent(Number(m.rA) / 1e18)} / ${percent(Number(m.rB) / 1e18)}` : '·'}</span>
                  <span role="cell" className="tg-mono tg-hide-sm">{usdc(BigInt(m.poolA) + BigInt(m.poolB))}</span>
                  <span role="cell" className="tg-past-result">{won(m) ? <><Badge side={m.winner as 0 | 1} /><span className="tg-small">won</span></> : voided(m) ? <Chip kind="void">Void</Chip> : <span className="tg-small tg-muted">{result(m, now, config.toleranceS)}</span>}</span>
                </button>
                <div className="tg-past-panel" id={`past-${m.id}`}><div>{isOpen && <Expanded m={m} now={now} />}</div></div>
              </div>
            );
          })}
        </div>
      )}
      {full && all.length > per && (
        <div className="tg-spread tg-past-foot">
          <span className="tg-note tg-mono">{at * per + 1}–{Math.min(all.length, at * per + per)} of {all.length}</span>
          <span className="tg-row"><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={at === 0} onClick={() => { setPage(at - 1); setOpen(undefined); }}>Previous</button><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={at >= pages - 1} onClick={() => { setPage(at + 1); setOpen(undefined); }}>Next</button></span>
        </div>
      )}
      {!full && all.length > per && <Link className="tg-btn tg-btn-2 tg-btn-sm tg-past-all" href="/markets">See all {all.length} past markets</Link>}
    </Card>
  );
}

/** Loaded on first open only: the race, both line-ups and the proven result. */
function Expanded({ m, now }: { m: Market; now: number }) {
  const race = useApi<Race>(m.openTs ? `/api/race?market=${m.id}` : undefined, 300_000), prices = useApi<Prices>(`/api/prices?market=${m.id}`, 300_000);
  const proofs = useApi<Proofs>(`/api/snapshots?market=${m.id}`, 300_000), [hot, setHot] = useState<string>();
  const total = BigInt(m.poolA) + BigInt(m.poolB), paid = total - BigInt(m.feePaid), gap = Math.abs(Number(m.rA) - Number(m.rB)) / 1e18;
  const side = (n: 0 | 1) => (
    <div className="tg-mini">
      <div className="tg-spread"><span className="tg-row tg-caps"><Badge side={n} />{n === 0 ? m.a.label : m.b.label}{won(m) && m.winner === n && <span className="tg-faint"> · winner</span>}</span><span className="tg-mono tg-small">{m.closeTs ? percent(Number(n === 0 ? m.rA : m.rB) / 1e18) : ''}</span></div>
      <Pack coins={coinsOf(m, n, prices.data, race.data)} n={n} hot={hot} setHot={setHot} loading={!prices.data && !prices.error} prices={prices.data} onTip={() => {}} height={190} />
    </div>
  );
  return (
    <div className="tg-past-grid">
      <div className="tg-mini">
        <div className="tg-spread"><span className="tg-caps">Race</span><span className="tg-legend"><i className="tg-sw-proven" />Proven start and finish</span></div>
        <RacePlot m={m} race={race.data} error={race.error} proofs={proofs.data} now={now} height={190} />
      </div>
      {side(0)}
      {side(1)}
      <div className="tg-mini tg-past-res">
        <span className="tg-caps tg-faint">Result</span>
        <b className="tg-past-big">{won(m) ? `${m.winner === 0 ? m.a.label : m.b.label} won by ${percent(gap).replace('+', '')}` : voided(m) ? 'Voided' : 'Not settled yet'}</b>
        <div className="tg-well tg-payout">
          <div><span>Pool</span><b>{usdc(total)} USDC</b></div>
          <div><span>{voided(m) ? 'Refunded' : 'Paid to winners'}</span><b>{usdc(voided(m) ? total : paid)} USDC</b></div>
          <div><span>Bets</span><b>{m.betsA + m.betsB}</b></div>
        </div>
        {proofs.data?.settlement && <ProofPill small tx={proofs.data.settlement.tx} label={voided(m) ? 'Voided on Solana' : 'Proven on Solana'} />}
        <Link href={`/m/${m.id}`} className="tg-btn tg-btn-sm">Open full market</Link>
        <Link href={`/m/${m.id}#verify`} className="tg-btn tg-btn-2 tg-btn-sm">Verify this result</Link>
      </div>
    </div>
  );
}
