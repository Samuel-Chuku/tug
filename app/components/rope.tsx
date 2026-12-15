'use client';
import { useEffect, useRef, useState } from 'react';
/** The rope card (components.md §4, §5, §9). Position and states come from `rope()` in lib/market.ts, as planned in the visual brief. */
import { phase, percent, returns, rope, usdc, type Phase } from '../lib/market.ts';
import type { Prices, Settlement, Snapshot } from '../lib/server.ts';
import type { Config, Market } from '../lib/tug.ts';
import { Attribution, Badge, Card, Chip, ProofPill } from './ui.tsx';
import { coinsOf, Pack } from './lineup.tsx';

/** The coin cluster: hover, focus or tap shows the side's 10 coins as bubbles sized by weight. A tap keeps it open for 5 s. */
function CoinPeek({ m, n, prices, children }: { m: Market; n: 0 | 1; prices?: Prices; children: React.ReactNode }) {
  const [open, setOpen] = useState(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hold = (ms: number) => { clearTimeout(timer.current); setOpen(true); timer.current = setTimeout(() => setOpen(false), ms); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const side = n === 0 ? m.a : m.b, coins = coinsOf(m, n, prices);
  return (
    <div className={`tg-peek${n === 1 ? ' tg-peek-b' : ''}`} onPointerEnter={e => e.pointerType === 'mouse' && hold(60_000)} onPointerLeave={e => e.pointerType === 'mouse' && hold(250)}>
      <button type="button" className="tg-logos" aria-expanded={open} aria-label={`Show the ${side.ids.length} coins in ${side.label}`} onClick={() => (open ? setOpen(false) : hold(5_000))} onKeyDown={e => e.key === 'Escape' && setOpen(false)}>{children}</button>
      {open && (
        <div className="tg-card tg-peek-pop" role="dialog" aria-label={`${side.label}: coins by weight`}>
          <div className="tg-caps tg-small">{side.label} · bubble size = weight</div>
          <Pack coins={coins} n={n} setHot={() => {}} loading={!prices} prices={prices} onTip={() => {}} height={200} />
          <Attribution />
        </div>
      )}
    </div>
  );
}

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

export function RopeCard({ m, config, now, prices, proofs, title, pricesError }: { m: Market; config: Config; now: number; prices?: Prices; proofs?: Proofs; title: string; pricesError?: string }) {
  const at = phase(m, now, config.toleranceS), usd = Object.fromEntries(Object.values(prices?.coins ?? {}).map(c => [c.id, c.usd]));
  const r = rope(m, now, config.toleranceS, usd);
  return (
    <Card order={1} icon="rope" title={title} label="Rope" sub={<span className="tg-mono">#{m.id} · {hhmm(m.lockTs).slice(0, 5)}–{hhmm(m.endTs)}{at !== 'open' && <span className="tg-closed"> · betting closed</span>}</span>} right={<StateChips m={m} at={at} now={now} />}>
      <Scoreboard m={m} at={at} prices={prices} />
      <RopeZone m={m} at={at} r={r} />
      <Ticks />
      <Note m={m} at={at} r={r} now={now} prices={prices} proofs={proofs} pricesError={pricesError} />
      <hr className="tg-hair" />
      <PoolSplit m={m} closed={at !== 'open'} />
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
        <CoinPeek m={m} n={n} prices={prices}>
          {(n === 1 ? [...top].reverse() : top).map(c => { const img = prices?.coins[c.id]?.image; return img ? <img key={c.id} src={img} alt="" loading="lazy" /> : <span key={c.id} />; })}
          <span>+{side.ids.length - top.length}</span>
        </CoinPeek>
        <div className="tg-score">{big}</div>
      </div>
    );
  };
  return <div className="tg-score-grid">{plate(0)}<span className="tg-caps tg-vs">VS</span>{plate(1)}</div>;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return { ref, w };
}

/** The tug of war itself: a braided rope between two teams, a knot with a ribbon, and win lines at ±2% (visual brief, "the rope"). */
function RopeZone({ m, at, r }: { m: Market; at: Phase; r: ReturnType<typeof rope> }) {
  const { ref, w } = useWidth(), [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 60); return () => clearTimeout(t); }, []);
  const H = 96, Y = 50, settled = at === 'settled', proving = at === 'locked', frozen = at === 'ended' || at === 'settling', live = at === 'live';
  const why = at === 'refunding' || m.poolA === '0' || m.poolB === '0' ? 'ONE SIDE EMPTY' : m.closeTs && Math.abs(Number(m.rA) - Number(m.rB)) / 1e18 < 0.0001 ? 'TIE' : 'NO PROOF';
  // Knot: 50% − clamp(gap / 2%) × 46% (A ahead pulls left). Settled snaps to the winner's win line and beyond.
  const pct = settled ? (m.winner === 0 ? 4 : 96) : 50 + r.pull * 46, X = (w * (ready ? pct : 50)) / 100;
  const leadSide = settled ? m.winner : r.ahead, lead = !r.slack && leadSide !== undefined && !r.tie;
  const sag = r.slack ? 26 : 8 * (1 - Math.min(1, Math.abs(r.pull) * 1.4)) + (settled ? 0 : 2);
  const rope = `M 30 ${Y} Q ${w / 2} ${Y + sag * 2} ${w - 30} ${Y}`;
  const gapText = r.gap === undefined ? '' : percent(Math.abs(r.gap)).replace('+', '');
  const ribbon = settled ? 'var(--tg-proven)' : lead ? `var(--tg-side-${leadSide === 0 ? 'a' : 'b'})` : 'var(--tg-ink-3)';
  const flow = live && lead ? (leadSide === 0 ? 'tg-flow-l' : 'tg-flow-r') : '';
  const speed = `${Math.max(0.6, 2.4 - Math.abs(r.pull) * 1.8)}s`;
  const pennant = r.slack ? null : at === 'open' ? <b className="tg-pen-open">OPEN</b>
    : proving ? <b className="tg-pen-proving">PROVING</b>
    : settled ? <b className="tg-pen-proven">{name(m, m.winner)} wins by {gapText}</b>
    : r.gap === undefined ? <b className="tg-pen-est">WAITING FOR PRICES</b>
    : r.tie ? <b className="tg-pen-est">TIE</b>
    : <b className="tg-pen-est">{r.ahead === 0 ? 'A' : 'B'} +{gapText}{frozen ? ' · EST' : ''}</b>;
  const penLeft = settled ? Math.min(Math.max(X, 110), w - 110) : Math.min(Math.max(X, 60), w - 60);
  return (
    <div ref={ref} className={`tg-rope2${proving ? ' is-proving' : ''}${frozen ? ' is-frozen' : ''}${settled ? ' is-settled' : ''}${r.slack ? ' is-slack' : ''}`} role="img" aria-label={r.text}>
      {w > 0 && (
        <svg width={w} height={H} aria-hidden="true">
          <defs>
            <pattern id="tg-dither-r" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="var(--tg-dither-dot)" /></pattern>
          </defs>
          {/* ground: tie zone and the two win lines */}
          <rect x={w / 2 - 8} y={16} width={16} height={68} rx={4} fill="var(--tg-card-sunk)" />
          <line x1={w / 2} x2={w / 2} y1={20} y2={80} stroke="var(--tg-ink-3)" strokeWidth={2} strokeDasharray="3 3" />
          {[0.04, 0.96].map(f => <line key={f} x1={w * f} x2={w * f} y1={30} y2={80} stroke="var(--tg-line)" strokeWidth={2} />)}
          {/* rope: base, the leader's stretch, braid bands that flow toward the side pulling */}
          <path d={rope} fill="none" stroke="var(--tg-rope-base)" strokeWidth={12} strokeLinecap="round" opacity={frozen ? 0.6 : 1} />
          {lead && <path d={rope} fill="none" stroke={`var(--tg-side-${leadSide === 0 ? 'a' : 'b'})`} strokeWidth={12} strokeLinecap="butt"
            strokeDasharray={`${Math.abs(X - w / 2)} ${w * 2}`} strokeDashoffset={X < w / 2 ? -(X - 30) : -(w / 2 - 30)} className="tg-rope-lead2" opacity={frozen ? 0.6 : 1} />}
          <path d={rope} fill="none" stroke="var(--tg-ink)" strokeOpacity={0.18} strokeWidth={12} strokeDasharray="3 5" className={flow} style={{ animationDuration: speed }} />
          {proving && <path d={rope} fill="none" stroke="url(#tg-dither-r)" strokeWidth={12} />}
          {/* the two teams' grips */}
          <rect x={14} y={Y - 16} width={20} height={32} rx={6} fill="var(--tg-side-a)" />
          <rect x={w - 34} y={Y - 16} width={20} height={32} rx={6} fill="var(--tg-side-b)" />
          <text x={24} y={Y + 4} textAnchor="middle" className="tg-grip">A</text>
          <text x={w - 24} y={Y + 4} textAnchor="middle" className="tg-grip tg-grip-b">B</text>
          {/* knot and ribbon */}
          {!r.slack && (
            <g className="tg-knot2" style={{ transform: `translateX(${X}px)` }}>
              <g className={live ? 'tg-sway' : ''}>
                <path d={`M -6 ${Y + 6} L 6 ${Y + 6} L 4 ${Y + 30} L 0 ${Y + 25} L -4 ${Y + 30} Z`} fill={ribbon} stroke="var(--tg-ink)" strokeOpacity={0.25} />
              </g>
              <rect x={-11} y={Y - 11} width={22} height={22} rx={5} fill="var(--tg-ink)" stroke="var(--tg-card)" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {r.slack && <span className="tg-pen-void"><Chip kind="void">VOID · {why}</Chip></span>}
      {pennant && w > 0 && <span className="tg-rope-pennant2" style={{ transform: `translateX(${penLeft}px) translateX(-50%)` }}>{pennant}</span>}
    </div>
  );
}

function Ticks() {
  const marks: [number, string][] = [[-1, '2%'], [-0.75, ''], [-0.5, '1%'], [-0.25, ''], [0, 'TIE'], [0.25, ''], [0.5, '1%'], [0.75, ''], [1, '2%']];
  return <div className="tg-ticks" aria-hidden="true">{marks.map(([t, l]) => <span key={t} style={{ left: `${50 + t * 46}%` }}>{l}</span>)}</div>;
}

function Note({ m, at, r, now, prices, proofs, pricesError }: { m: Market; at: Phase; r: ReturnType<typeof rope>; now: number; prices?: Prices; proofs?: Proofs; pricesError?: string }) {
  const close = proofs?.snapshots.find(s => s.kind === 'close'), done = proofs?.settlement;
  let left, right;
  if (at === 'open') left = `Bets close at ${hhmm(m.lockTs)}. Returns are measured from then.`;
  else if (at === 'locked') left = 'Starting prices being proven.';
  else if (at === 'live' && r.gap === undefined) left = pricesError ? 'Current prices didn\'t load, so there is no estimate right now. Retrying in a minute. Nothing about the result is affected.' : 'Loading current prices…';
  else if (at === 'live') { left = <>Estimate from current prices · <Attribution /></>; right = prices && <span className="tg-faint">Updated {Math.max(1, Math.round(now - prices.at / 1000))}s ago</span>; }
  else if (at === 'ended' || at === 'settling') left = m.closeTs ? 'Final prices proven. Settling shortly.' : 'Final prices being proven. This position is an estimate.';
  else if (at === 'settled') { left = `Proven result. Final prices proven at ${hms(m.closeTs)}.`; right = done ? <ProofPill tx={done.tx} /> : close ? <ProofPill tx={close.tx} label="Final prices proven" /> : undefined; }
  else left = `Everyone gets a refund. Reason: ${at === 'refunding' || m.poolA === '0' || m.poolB === '0' ? 'one side had no bets' : m.closeTs ? 'the two returns were within 0.01%' : 'a price proof did not arrive in time'}.`;
  return <div className="tg-rope-note"><span>{left}</span>{right}<span className="tg-sr">{r.text}</span></div>;
}

export function PoolSplit({ m, closed }: { m: Market; closed?: boolean }) {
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
      {(!a || !b) && m.state === 0 && <p className="tg-note">{closed ? `Nobody bet on ${name(m, a ? 1 : 0)}, so this market is refunded in full.` : `No bets on ${name(m, a ? 1 : 0)} yet. If it stays empty, the market refunds.`}</p>}
    </div>
  );
}
