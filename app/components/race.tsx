'use client';
/** Race chart (components.md §6): each basket's return since the starting prices, hand-built SVG. Display only. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { area, curveMonotoneX, line } from 'd3-shape';
import { percent } from '../lib/market.ts';
import { yDomain, type Point, type Race } from '../lib/race.ts';
import type { Market } from '../lib/tug.ts';
import type { Proofs } from './rope.tsx';
import { Attribution, Card, Chip, solscan } from './ui.tsx';

const PAD = { l: 44, r: 16, t: 12, b: 26 };
const hm = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
const pct1 = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%`;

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


export function RaceCard(p: { m: Market; race?: Race; error?: string; proofs?: Proofs; now: number }) {
  const settled = !!p.race?.final && p.m.state !== 0;
  return (
    <Card order={3} icon="chart" title="Race since lock" sub="Each basket's return since the starting prices, weighted as committed"
      right={<><span className="tg-legend"><i className="tg-sw-a" />A<i className="tg-sw-b" />B<i className="tg-sw-proven" />Proven</span>{!settled && <Chip kind="est">EST</Chip>}</>}>
      <RacePlot {...p} />
    </Card>
  );
}

/** The chart alone, also used small inside past-market rows. */
export function RacePlot({ m, race, error, proofs, now, height }: { m: Market; race?: Race; error?: string; proofs?: Proofs; now: number; height?: number }) {
  const { ref, w } = useWidth(), uid = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number>();
  const mobile = w > 0 && w < 560, H = height ?? (mobile ? 200 : 280);
  const pts = race?.points ?? [], settled = !!race?.final && m.state !== 0, proving = !m.openTs && m.state === 0 && now >= m.lockTs;
  const [y0, y1] = yDomain(pts), iw = Math.max(1, w - PAD.l - PAD.r), ih = H - PAD.t - PAD.b;
  const x = (t: number) => PAD.l + ((t - m.lockTs) / (m.endTs - m.lockTs)) * iw;
  const y = (v: number) => PAD.t + ((y1 - v) / (y1 - y0)) * ih;
  const step = y1 - y0 > 0.03 ? 0.01 : 0.005, grid: number[] = [];
  for (let v = Math.ceil(y0 / step) * step; v <= y1 + 1e-9; v += step) grid.push(Math.round(v * 1e4) / 1e4);
  const hours: number[] = [];
  for (let t = Math.ceil(m.lockTs / 3600) * 3600; t <= m.endTs; t += 3600) hours.push(t);
  const nowT = Math.min(Math.max(now, m.lockTs), m.endTs), future = !settled && now < m.endTs;
  const mk = (k: 'a' | 'b') => ({
    line: line<Point>().x(p => x(p.t)).y(p => y(p[k])).curve(curveMonotoneX)(pts) ?? '',
    area: area<Point>().x(p => x(p.t)).y0(PAD.t + ih).y1(p => y(p[k])).curve(curveMonotoneX)(pts) ?? '',
  });
  const A = mk('a'), B = mk('b'), hp = hover !== undefined ? pts[hover] : undefined;
  const openTx = proofs?.snapshots.find(s => s.kind === 'open')?.tx, closeTx = proofs?.snapshots.find(s => s.kind === 'close')?.tx;

  const near = (px: number) => { let best = 0; pts.forEach((p, i) => { if (Math.abs(x(p.t) - px) < Math.abs(x(pts[best].t) - px)) best = i; }); return best; };
  const onMove = (e: PointerEvent<SVGSVGElement>) => { if (!pts.length) return; const r = e.currentTarget.getBoundingClientRect(); setHover(near(e.clientX - r.left)); };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!pts.length || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    setHover(h => Math.min(pts.length - 1, Math.max(0, (h ?? pts.length - 1) + (e.key === 'ArrowRight' ? 1 : -1))));
  };
  const summary = pts.length ? `${m.a.label} ${percent(pts.at(-1)!.a)}, ${m.b.label} ${percent(pts.at(-1)!.b)} at ${hm(pts.at(-1)!.t)} UTC${settled ? ', proven final result' : ', estimate'}.` : 'No data yet.';

  return (
    <div>
      <div ref={ref} className="tg-race" style={{ height: H }}>
        {error && !race && <p className="tg-error" style={{ position: 'absolute', inset: 'auto 0 0 0' }}>The race chart didn&apos;t load. Retrying in 5 minutes. The rope above still shows the current estimate.</p>}
        {w > 0 && (
          <svg width={w} height={H} role="img" aria-labelledby={`${uid}-t`} tabIndex={pts.length ? 0 : -1} onPointerMove={onMove} onPointerLeave={() => setHover(undefined)} onKeyDown={onKey} onBlur={() => setHover(undefined)}>
            <title id={`${uid}-t`}>{`Race chart, ${m.a.label} vs ${m.b.label}. ${summary}`}</title>
            <defs>
              <linearGradient id={`${uid}-a`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--tg-fill-a-top)" /><stop offset="1" stopColor="var(--tg-fill-a-top)" stopOpacity="0" /></linearGradient>
              <linearGradient id={`${uid}-b`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--tg-fill-b-top)" /><stop offset="1" stopColor="var(--tg-fill-b-top)" stopOpacity="0" /></linearGradient>
              <pattern id={`${uid}-d`} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="var(--tg-dither-dot)" /></pattern>
            </defs>
            {grid.map(v => (
              <g key={v}>
                <line x1={PAD.l} x2={PAD.l + iw} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--tg-ink-3)' : 'var(--tg-grid)'} strokeDasharray={v === 0 ? '3 3' : undefined} />
                <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" className="tg-axis">{v === 0 ? '0%' : pct1(v)}</text>
              </g>
            ))}
            {hours.map((t, i) => <text key={t} x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === hours.length - 1 ? 'end' : 'middle'} className="tg-axis">{mobile && i % 2 && i !== hours.length - 1 ? '' : hm(t)}</text>)}
            {future && (
              <g>
                <rect x={x(nowT)} y={PAD.t} width={Math.max(0, x(m.endTs) - x(nowT))} height={ih} fill="var(--tg-card-sunk)" opacity="0.55" />
                {x(m.endTs) - x(nowT) > 120 && <text x={(x(nowT) + x(m.endTs)) / 2} y={PAD.t + ih / 2} textAnchor="middle" className="tg-axis">FINAL PRICES {hm(m.endTs)}</text>}
                {now >= m.lockTs && <><line x1={x(nowT)} x2={x(nowT)} y1={PAD.t} y2={PAD.t + ih} stroke="var(--tg-ink-3)" strokeDasharray="2 3" /><text x={x(nowT) + 4} y={PAD.t + 10} className="tg-axis">NOW</text></>}
              </g>
            )}
            {!race && !error && <rect x={PAD.l} y={y(0) - 6} width={iw} height={12} fill={`url(#${uid}-d)`} />}
            {pts.length > 1 && <>
              <path className="tg-fade" d={B.area} fill={`url(#${uid}-b)`} /><path className="tg-fade" d={A.area} fill={`url(#${uid}-a)`} />
              <path className="tg-draw" pathLength={1} d={B.line} fill="none" stroke="var(--tg-side-b)" strokeWidth="2.5" /><path className="tg-draw" pathLength={1} d={A.line} fill="none" stroke="var(--tg-side-a)" strokeWidth="2.5" />
              {!settled && (['b', 'a'] as const).map(k => <g key={k} className="tg-live-end"><circle cx={x(pts.at(-1)!.t)} cy={y(pts.at(-1)![k])} r="4" fill={`var(--tg-side-${k})`} /><circle className="tg-ping" cx={x(pts.at(-1)!.t)} cy={y(pts.at(-1)![k])} r="4" fill="none" stroke={`var(--tg-side-${k})`} strokeWidth="2" /></g>)}
            </>}
            {m.openTs > 0 && pts.length > 0 && (openTx
              ? <a href={solscan(openTx)} target="_blank" rel="noopener" aria-label="Starting prices proven on Solana. Open the transaction on Solscan"><circle cx={x(pts[0].t)} cy={y(0)} r="7" fill="var(--tg-proven)" stroke="var(--tg-card)" strokeWidth="2" /></a>
              : <circle cx={x(pts[0].t)} cy={y(0)} r="7" fill={`url(#${uid}-d)`} stroke="var(--tg-card)" strokeWidth="2" />)}
            {proving && <circle cx={x(m.lockTs)} cy={y(0)} r="7" fill={`url(#${uid}-d)`} stroke="var(--tg-card)" strokeWidth="2" />}
            {settled && race?.final && closeTx && (['a', 'b'] as const).map(k => (
              <a key={k} href={solscan(closeTx)} target="_blank" rel="noopener" aria-label="Final prices proven on Solana. Open the transaction on Solscan"><circle cx={x(race.final!.t)} cy={y(race.final![k])} r="7" fill="var(--tg-proven)" stroke="var(--tg-card)" strokeWidth="2" /></a>
            ))}
            {hp && (
              <g pointerEvents="none">
                <line x1={x(hp.t)} x2={x(hp.t)} y1={PAD.t} y2={PAD.t + ih} stroke="var(--tg-ink-2)" strokeDasharray="3 3" />
                <circle cx={x(hp.t)} cy={y(hp.b)} r="5" fill="var(--tg-side-b)" stroke="var(--tg-card)" strokeWidth="2" />
                <circle cx={x(hp.t)} cy={y(hp.a)} r="5" fill="var(--tg-side-a)" stroke="var(--tg-card)" strokeWidth="2" />
              </g>
            )}
          </svg>
        )}
        {hp && w > 0 && (
          <div className="tg-tip" style={{ left: x(hp.t) + 14 + 200 > w ? x(hp.t) - 14 - 200 : x(hp.t) + 14, top: PAD.t }} aria-hidden="true">
            <p className="tg-mono tg-small tg-muted">{hm(hp.t)} UTC · {settled && race?.final?.t === hp.t ? 'proven' : 'estimate'}</p>
            <div className="tg-tip-row"><span><i className="tg-sw-a" />{m.a.label}</span><b>{percent(hp.a)}</b></div>
            <div className="tg-tip-row"><span><i className="tg-sw-b" />{m.b.label}</span><b>{percent(hp.b)}</b></div>
            <div className="tg-tip-row tg-tip-gap"><span>Gap</span><b>{hp.a === hp.b ? 'tie' : `${hp.a > hp.b ? 'A' : 'B'} ${percent(Math.abs(hp.a - hp.b))}`}</b></div>
          </div>
        )}
      </div>
      <div className="tg-sr"><table><caption>Race chart values</caption><thead><tr><th>Time (UTC)</th><th>{m.a.label}</th><th>{m.b.label}</th></tr></thead>
        <tbody>{pts.map(p => <tr key={p.t}><td>{hm(p.t)}</td><td>{percent(p.a)}</td><td>{percent(p.b)}</td></tr>)}</tbody></table></div>
      <p className="tg-note">{pts.length === 0 && !error ? (m.openTs ? 'Loading the race…' : (m.poolA === '0' || m.poolB === '0') && now >= m.lockTs ? 'No race: one side had no bets, so no prices are taken and every bet is refunded. ' : m.state !== 0 ? 'No race: the starting prices never arrived, so every bet is refunded. ' : 'The race starts when the starting prices are proven, just after betting closes. ') : ''}Estimate from CoinGecko prices every 5 minutes. Only the start and finish are proven. <Attribution /></p>
    </div>
  );
}
