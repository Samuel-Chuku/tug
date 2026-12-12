'use client';
/** The rope card (components.md §4, §5, §9). Position and states come from `rope()` in lib/market.ts, as planned in the visual brief. */
import { phase, percent, returns, rope, usdc, type Phase } from '../lib/market.ts';
import type { Prices, Settlement, Snapshot } from '../lib/server.ts';
import type { Config, Market } from '../lib/tug.ts';
import { Attribution, Badge, Card, Chip, ProofPill } from './ui.tsx';

export const hhmm = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16) + ' UTC';
const hms = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 19) + ' UTC';
export const clock = (s: number) => { const t = Math.max(0, Math.floor(s)), two = (n: number) => String(n).padStart(2, '0'); return `${two(Math.floor(t / 3600))}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`; };
const name = (m: Market, n: number) => (n === 0 ? m.a.label : m.b.label);

export type Proofs = { snapshots: Snapshot[]; settlement?: Settlement };

/** The state chip and clock chip for a market's header. */
export function StateChips({ m, at, now }: { m: Market; at: Phase; now: number }) {
  return (
    <>
      {at === 'open' && <Chip kind="open">Open</Chip>}
      {at === 'live' && <Chip kind="live">Live</Chip>}
      {(at === 'locked' || at === 'ended' || at === 'settling') && <Chip kind="proving">Proving</Chip>}
      {(at === 'voided' || at === 'refunding') && <Chip kind="void">Void</Chip>}
      {at === 'settled' && <Chip kind="clock">Settled</Chip>}
      {at === 'open' && <Chip kind="clock">LOCKS {clock(m.lockTs - now)}</Chip>}
      {at === 'live' && <Chip kind="clock">ENDS {clock(m.endTs - now)}</Chip>}
      {(at === 'ended' || at === 'settling' || at === 'settled') && <Chip kind="clock">ENDED {hhmm(m.endTs).slice(0, 5)}</Chip>}
    </>
  );
}

export function RopeCard({ m, config, now, prices, proofs, title }: { m: Market; config: Config; now: number; prices?: Prices; proofs?: Proofs; title: string }) {
  const at = phase(m, now, config.toleranceS), usd = Object.fromEntries(Object.values(prices?.coins ?? {}).map(c => [c.id, c.usd]));
  const r = rope(m, now, config.toleranceS, usd);
  return (
    <Card order={1} icon="rope" title={title} label="Rope" sub={<span className="tg-mono">#{m.id} · {hhmm(m.lockTs).slice(0, 5)}–{hhmm(m.endTs)}</span>} right={<StateChips m={m} at={at} now={now} />}>
      <Scoreboard m={m} at={at} prices={prices} />
      <RopeZone m={m} at={at} r={r} />
      <Ticks />
      <Note m={m} at={at} r={r} now={now} prices={prices} proofs={proofs} />
      <hr className="tg-hair" />
      <PoolSplit m={m} />
    </Card>
  );
}

function Scoreboard({ m, at, prices }: { m: Market; at: Phase; prices?: Prices }) {
  const r = returns(m, Object.fromEntries(Object.values(prices?.coins ?? {}).map(c => [c.id, c.usd])));
  const ret = (n: 0 | 1) => (n === 0 ? r.a : r.b);
  const plate = (n: 0 | 1) => {
    const side = n === 0 ? m.a : m.b, top = side.ids.map((id, i) => ({ id, w: side.weights[i] })).sort((x, y) => y.w - x.w).slice(0, 4);
    let big;
    if (at === 'open' || at === 'refunding' || at === 'voided') big = <span className="tg-big"><span>{usdc(n === 0 ? m.poolA : m.poolB)}</span><small>USDC</small></span>;
    else if (at === 'settled') { const v = ret(n) ?? 0; big = <span className="tg-big"><span className={`tg-big-box ${m.winner === n ? 'tg-big-win' : 'tg-big-lose'}`}>{percent(v)}</span></span>; }
    else if (at === 'locked') big = <span className="tg-big"><span className="tg-dither-block" aria-label="being proven" /></span>;
    else {
      const v = ret(n), est = !r.final;
      big = v === undefined ? <span className="tg-big"><span className="tg-dither-block" aria-label="loading" /></span>
        : <span className="tg-big">{est && n === 1 && <Chip kind="est">EST</Chip>}<span className={n === 0 ? 'tg-big-a' : 'tg-big-b'}>{percent(v)}</span>{est && n === 0 && <Chip kind="est">EST</Chip>}</span>;
    }
    return (
      <div className={`tg-plate${n === 1 ? ' tg-plate-b' : ''}`}>
        <div className="tg-plate-name tg-caps">{n === 0 && <Badge side={0} />}<span>{side.label}</span>{n === 1 && <Badge side={1} />}</div>
        <div className="tg-logos" aria-hidden="true">
          {(n === 1 ? [...top].reverse() : top).map(c => { const img = prices?.coins[c.id]?.image; return img ? <img key={c.id} src={img} alt="" loading="lazy" /> : <span key={c.id} />; })}
          <span>+{side.ids.length - top.length}</span>
        </div>
        <div className="tg-score">{big}</div>
      </div>
    );
  };
  return <div className="tg-score-grid">{plate(0)}<span className="tg-caps tg-vs">VS</span>{plate(1)}</div>;
}

function RopeZone({ m, at, r }: { m: Market; at: Phase; r: ReturnType<typeof rope> }) {
  if (r.slack) {
    const why = at === 'refunding' || m.poolA === '0' || m.poolB === '0' ? 'ONE SIDE EMPTY' : m.closeTs && Math.abs(Number(m.rA) - Number(m.rB)) / 1e18 < 0.0001 ? 'TIE' : 'NO PROOF';
    return (
      <div className="tg-rope tg-rope-slack" role="img" aria-label={r.text}>
        <span className="tg-rope-hand tg-rope-hand-a" /><span className="tg-rope-hand tg-rope-hand-b" />
        <svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true"><path d="M0 16 Q50 64 100 16" vectorEffect="non-scaling-stroke" /></svg>
        <span className="tg-pen-void"><Chip kind="void">VOID · {why}</Chip></span>
      </div>
    );
  }
  const settled = at === 'settled', proving = at === 'locked', frozen = at === 'ended' || at === 'settling';
  // Knot: 50% − clamp(gap / 2%) × 46% (A ahead pulls left). Settled snaps to 4% / 96%.
  const x = settled ? (m.winner === 0 ? 4 : 96) : 50 + r.pull * 46;
  const leadSide = settled ? m.winner : r.ahead, lead = leadSide !== undefined && !r.tie;
  const pen = settled ? `calc(${m.winner === 0 ? '40px + 64px' : '100% - 104px'})` : `${x}%`;
  const gapText = r.gap === undefined ? '' : `${percent(Math.abs(r.gap))}`.replace('+', '');
  const pennant = at === 'open' ? <b className="tg-pen-open">OPEN</b>
    : proving ? <b className="tg-pen-proving">PROVING</b>
    : settled ? <b className="tg-pen-proven">{name(m, m.winner)} wins by {gapText}</b>
    : r.tie ? <b className="tg-pen-est">TIE</b>
    : <b className="tg-pen-est">{r.ahead === 0 ? 'A' : 'B'} +{gapText}{frozen ? ' · EST' : ''}</b>;
  return (
    <div className={`tg-rope${proving ? ' tg-rope-proving' : ''}${frozen ? ' tg-rope-frozen' : ''}${settled ? ' tg-rope-settled' : ''}`} role="img" aria-label={r.text} style={{ ['--x' as string]: `${x}%` }}>
      <span className="tg-rope-hand tg-rope-hand-a" /><span className="tg-rope-hand tg-rope-hand-b" />
      <span className="tg-rope-line" />
      {lead && <span className={`tg-rope-lead tg-rope-lead-${leadSide === 0 ? 'a' : 'b'}`} style={{ left: `${Math.min(x, 50)}%`, width: `${Math.abs(x - 50)}%` }} />}
      <span className="tg-rope-braidwrap"><span className="tg-rope-braid" /></span>
      <span className="tg-rope-tie" />
      <span className="tg-rope-knot" />
      <span className="tg-rope-pennant" style={{ left: pen }}>{pennant}<i /></span>
    </div>
  );
}

function Ticks() {
  const marks: [number, string][] = [[-1, '2%'], [-0.75, ''], [-0.5, '1%'], [-0.25, ''], [0, 'TIE'], [0.25, ''], [0.5, '1%'], [0.75, ''], [1, '2%']];
  return <div className="tg-ticks" aria-hidden="true">{marks.map(([t, l]) => <span key={t} style={{ left: `${50 + t * 46}%` }}>{l}</span>)}</div>;
}

function Note({ m, at, r, now, prices, proofs }: { m: Market; at: Phase; r: ReturnType<typeof rope>; now: number; prices?: Prices; proofs?: Proofs }) {
  const close = proofs?.snapshots.find(s => s.kind === 'close'), done = proofs?.settlement;
  let left, right;
  if (at === 'open') left = `Bets close at ${hhmm(m.lockTs)}. Returns are measured from then.`;
  else if (at === 'locked') left = 'Starting prices being proven.';
  else if (at === 'live') { left = <>Estimate from current prices · <Attribution /></>; right = prices && <span className="tg-faint">Updated {Math.max(1, Math.round(now - prices.at / 1000))}s ago</span>; }
  else if (at === 'ended' || at === 'settling') left = m.closeTs ? 'Final prices proven. Settling shortly.' : 'Final prices being proven. This position is an estimate.';
  else if (at === 'settled') { left = `Proven result. Final prices proven at ${hms(m.closeTs)}.`; right = done ? <ProofPill tx={done.tx} /> : close ? <ProofPill tx={close.tx} label="Final prices proven" /> : undefined; }
  else left = `Everyone gets a refund. Reason: ${at === 'refunding' || m.poolA === '0' || m.poolB === '0' ? 'one side had no bets' : m.closeTs ? 'the two returns were within 0.01%' : 'a price proof did not arrive in time'}.`;
  return <div className="tg-rope-note"><span>{left}</span>{right}<span className="tg-sr">{r.text}</span></div>;
}

export function PoolSplit({ m }: { m: Market }) {
  const a = BigInt(m.poolA), b = BigInt(m.poolB), sa = BigInt(m.seedA ?? 0), sb = BigInt(m.seedB ?? 0), total = a + b;
  const pct = (x: bigint) => (total ? Math.round(Number((x * 1000n) / total) / 10) : 0);
  const seg = (x: bigint, cls: string) => (x > 0n ? <i className={cls} style={{ flex: `${Number(x)} 0 0` }} /> : null);
  const empty = (n: 0 | 1) => <i className="tg-pool-empty" style={{ flex: '1 0 0' }} title={`No bets on ${name(m, n)} yet`} />;
  return (
    <div>
      <div className="tg-spread"><span className="tg-caps tg-faint">% of pool</span><span className="tg-mono">{usdc(total)} USDC</span></div>
      <div className="tg-pool-bar" role="img" aria-label={`${m.a.label} ${pct(a)}% of the pool, ${m.b.label} ${pct(b)}%. Team starter bets: ${usdc(sa)} and ${usdc(sb)} USDC.`}>
        {a ? <>{seg(a - sa, 'tg-pool-a')}{seg(sa, 'tg-pool-seed-a')}</> : empty(0)}
        {b ? <>{seg(sb, 'tg-pool-seed-b')}{seg(b - sb, 'tg-pool-b')}</> : empty(1)}
      </div>
      <div className="tg-pool-legend">
        <span><b>{pct(a)}%</b> · {usdc(a)} USDC · {m.betsA} {m.betsA === 1 ? 'bet' : 'bets'}</span>
        <span className="tg-row"><span className="tg-hatch-sq" aria-hidden="true" /> team starter bets</span>
        <span><b>{pct(b)}%</b> · {usdc(b)} USDC · {m.betsB} {m.betsB === 1 ? 'bet' : 'bets'}</span>
      </div>
      {(!a || !b) && m.state === 0 && <p className="tg-note">No bets on {name(m, a ? 1 : 0)} yet. If it stays empty, the market refunds.</p>}
    </div>
  );
}
