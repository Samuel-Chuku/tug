'use client';
/** Line-ups (components.md §7): each basket's coins as bubbles sized by committed weight, plus the table form. */
import { useEffect, useId, useRef, useState } from 'react';
import { hierarchy, pack } from 'd3-hierarchy';
import type { Race } from '../lib/race.ts';
import type { Prices } from '../lib/server.ts';
import type { Market } from '../lib/tug.ts';
import { Attribution, Badge, Card } from './ui.tsx';

type Coin = { id: string; w: number; symbol: string; name: string; image?: string; change?: number };
const arrow = (c?: number) => (c === undefined ? '' : `${c >= 0 ? '▲' : '▼'}${(Math.abs(c) * 100).toFixed(1)}`);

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

/** Coins of one side with names, logos and change since lock (proven once settled, else an estimate). */
export function coinsOf(m: Market, n: 0 | 1, prices?: Prices, race?: Race): Coin[] {
  const s = n === 0 ? m.a : m.b;
  return s.ids.map((id, i) => {
    const c = prices?.coins[id], open = Number(m.openPrices[n * 10 + i]) / 1e18;
    const change = race?.change?.[id] ?? (c && open > 0 ? c.usd / open - 1 : undefined);
    return { id, w: s.weights[i], symbol: c?.symbol ?? id.toUpperCase(), name: c?.name ?? id, image: c?.image, change };
  }).sort((x, y) => y.w - x.w);
}

function Pack({ coins, n, hot, setHot, loading }: { coins: Coin[]; n: 0 | 1; hot?: string; setHot(id?: string): void; loading: boolean }) {
  const { ref, w } = useWidth(), uid = useId().replace(/:/g, ''), k = n === 0 ? 'a' : 'b';
  const h = w > 0 && w < 360 ? 220 : 260;
  const root = w > 0 ? pack<{ coin?: Coin; children?: { coin: Coin }[] }>().size([w, h]).padding(5)(
    hierarchy<{ coin?: Coin; children?: { coin: Coin }[] }>({ children: coins.map(coin => ({ coin })) }, d => d.children).sum(d => d.coin?.w ?? 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)),
  ) : undefined;
  return (
    <div ref={ref} style={{ height: h }}>
      {root && (
        <svg width={w} height={h} role="img" aria-label={`${coins.length} coins, sized by weight`}>
          <defs>
            <radialGradient id={`${uid}-big`} cx="38%" cy="34%" r="72%"><stop offset="0" stopColor={`var(--tg-side-${k}-glow)`} /><stop offset="0.62" stopColor={`var(--tg-side-${k})`} /><stop offset="1" stopColor={`var(--tg-side-${k})`} stopOpacity="0.72" /></radialGradient>
            <radialGradient id={`${uid}-small`} cx="38%" cy="34%" r="72%"><stop offset="0" stopColor={`var(--tg-side-${k}-soft)`} /><stop offset="1" stopColor={`var(--tg-side-${k})`} stopOpacity="0.38" /></radialGradient>
            <pattern id={`${uid}-d`} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="var(--tg-dither-dot)" /></pattern>
          </defs>
          {root.leaves().map(l => {
            const c = l.data.coin!, big = c.w >= 900, size = Math.max(10, Math.min(16, l.r / 3.2)), fits = c.symbol.length * size * 0.74 < 1.8 * l.r;
            const second = `${(c.w / 100).toFixed(c.w % 100 ? 1 : 0)}%${c.change !== undefined ? ` · ${arrow(c.change)}` : ''}`, fits2 = l.r > 30 && second.length * 7.2 < 1.8 * l.r;
            const ink = big ? `var(--tg-side-${k}-ink)` : 'var(--tg-ink)';
            return (
              <g key={c.id} onPointerEnter={() => setHot(c.id)} onPointerLeave={() => setHot(undefined)}>
                <title>{`${c.symbol} · ${(c.w / 100).toFixed(1)}% of basket${c.change !== undefined ? ` · ${c.change >= 0 ? '+' : '−'}${(Math.abs(c.change) * 100).toFixed(1)}% since lock` : ''}`}</title>
                <circle cx={l.x} cy={l.y} r={l.r} fill={loading ? `url(#${uid}-d)` : `url(#${uid}-${big ? 'big' : 'small'})`} stroke={hot === c.id ? 'var(--tg-ink)' : 'none'} strokeWidth="2" />
                {!loading && fits && <text x={l.x} y={l.y + (fits2 ? -2 : size / 3)} textAnchor="middle" className="tg-bubble-sym" style={{ fontSize: size, fill: ink }}>{c.symbol}</text>}
                {!loading && fits && fits2 && <text x={l.x} y={l.y + 13} textAnchor="middle" className="tg-bubble-sub" style={{ fill: ink }}>{second}</text>}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function LineupCard({ m, prices, race, error }: { m: Market; prices?: Prices; race?: Race; error?: string }) {
  const [hot, setHot] = useState<string>(), [table, setTable] = useState(false);
  const sides = ([0, 1] as const).map(n => ({ n, coins: coinsOf(m, n, prices, race), label: n === 0 ? m.a.label : m.b.label }));
  const proven = !!race?.proven;
  return (
    <Card order={4} icon="bubbles" title="Line-ups" sub="Bubble size is each coin's weight in its basket. Weights capped at 25%, committed at creation.">
      {error && !prices && <p className="tg-error" style={{ marginBottom: 'var(--tg-s-3)' }}>Prices didn&apos;t load. Weights are shown; changes will appear when prices return.</p>}
      <div className="tg-lineup">
        {sides.map(({ n, coins, label }) => (
          <div key={n} className="tg-well" style={{ padding: 'var(--tg-s-4)' }}>
            <div className="tg-spread" style={{ marginBottom: 'var(--tg-s-2)' }}><span className="tg-row tg-caps"><Badge side={n} />{label}</span><span className="tg-mono tg-small tg-muted">{coins.length} coins</span></div>
            <Pack coins={coins} n={n} hot={hot} setHot={setHot} loading={!prices && !error} />
          </div>
        ))}
      </div>
      <div className="tg-spread tg-note">
        <span>▲▼ change since lock, {proven ? 'from the proven final prices' : 'estimate'} · <Attribution /></span>
        <a className="tg-link" href={`https://solscan.io/account/${m.address}?cluster=devnet`} target="_blank" rel="noopener">Weights stored in the market account ↗</a>
      </div>
      <button type="button" className="tg-toggle" aria-expanded={table} onClick={() => setTable(!table)}>{table ? 'Hide the table ▴' : `Show all ${sides[0].coins.length + sides[1].coins.length} coins as a table ▾`}</button>
      {table && (
        <div className="tg-lineup" style={{ marginTop: 'var(--tg-s-3)' }}>
          {sides.map(({ n, coins, label }) => (
            <table key={n} className="tg-table">
              <caption className="tg-sr">{label}</caption>
              <thead><tr><th className="tg-caps">Coin</th><th className="tg-caps">Weight</th><th className="tg-caps">Since lock</th></tr></thead>
              <tbody>{coins.map(c => (
                <tr key={c.id} className={hot === c.id ? 'tg-hot' : undefined} onPointerEnter={() => setHot(c.id)} onPointerLeave={() => setHot(undefined)}>
                  <td>{c.image && <img src={c.image} alt="" loading="lazy" />}<b>{c.symbol}</b> <span className="tg-muted tg-small">{c.name}</span></td>
                  <td className="tg-mono"><span className="tg-wbar" aria-hidden="true"><i style={{ width: `${(c.w / 2500) * 100}%`, background: `var(--tg-side-${n === 0 ? 'a' : 'b'})` }} /></span>{(c.w / 100).toFixed(1)}%</td>
                  <td className="tg-mono">{c.change === undefined ? <span className="tg-faint">·</span> : `${arrow(c.change)}%`}</td>
                </tr>
              ))}</tbody>
            </table>
          ))}
        </div>
      )}
    </Card>
  );
}
