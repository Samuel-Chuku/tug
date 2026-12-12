'use client';
/** Line-ups (components.md §7): each basket's coins as bubbles sized by committed weight, plus the table form. */
import { useEffect, useId, useRef, useState } from 'react';
import { hierarchy, pack } from 'd3-hierarchy';
import type { Race } from '../lib/race.ts';
import type { Prices } from '../lib/server.ts';
import type { Market } from '../lib/tug.ts';
import { Ext } from './icons.tsx';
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

type Tip = { c: Coin; x: number; y: number; r: number; n: 0 | 1 };

export function Pack({ coins, n, hot, setHot, loading, prices, onTip, height }: { coins: Coin[]; n: 0 | 1; hot?: string; setHot(id?: string): void; loading: boolean; prices?: Prices; onTip(t?: Tip): void; height?: number }) {
  const { ref, w } = useWidth(), uid = useId().replace(/:/g, ''), k = n === 0 ? 'a' : 'b';
  const h = height ?? (w > 0 && w < 360 ? 220 : 260);
  const root = w > 0 ? pack<{ coin?: Coin; children?: { coin: Coin }[] }>().size([w, h]).padding(6)(
    hierarchy<{ coin?: Coin; children?: { coin: Coin }[] }>({ children: coins.map(coin => ({ coin })) }, d => d.children).sum(d => d.coin?.w ?? 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)),
  ) : undefined;
  return (
    <div ref={ref} style={{ height: h, position: 'relative' }}>
      {root && (
        <svg width={w} height={h} role="img" aria-label={`${coins.length} coins, sized by weight`} className="tg-pack" onPointerLeave={() => { setHot(undefined); onTip(undefined); }}>
          <defs>
            <radialGradient id={`${uid}-big`} cx="38%" cy="34%" r="72%"><stop offset="0" stopColor={`var(--tg-side-${k}-glow)`} /><stop offset="0.62" stopColor={`var(--tg-side-${k})`} /><stop offset="1" stopColor={`var(--tg-side-${k})`} stopOpacity="0.72" /></radialGradient>
            <radialGradient id={`${uid}-small`} cx="38%" cy="34%" r="72%"><stop offset="0" stopColor={`var(--tg-side-${k}-soft)`} /><stop offset="1" stopColor={`var(--tg-side-${k})`} stopOpacity="0.38" /></radialGradient>
            <pattern id={`${uid}-d`} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="var(--tg-dither-dot)" /></pattern>
          </defs>
          {root.leaves().map((l, idx) => {
            // The logo fills the bubble, inside a team-coloured ring (Samuel, 12 Dec), so its size is the coin's weight.
            const c = l.data.coin!, big = c.w >= 900, img = prices?.coins[c.id]?.image, ring = Math.max(2, Math.min(5, l.r * 0.1)), logo = 2 * (l.r - ring);
            const size = Math.max(10, Math.min(16, l.r / 3.2)), fits = c.symbol.length * size * 0.74 < 1.8 * l.r;
            const show = () => { setHot(c.id); onTip({ c, x: l.x, y: l.y, r: l.r, n }); };
            return (
              <g key={c.id} className="tg-bubble" tabIndex={0} aria-label={`${c.symbol}, ${(c.w / 100).toFixed(1)}% of basket`}
                style={{ animationDelay: `${idx * 50}ms, ${-(idx * 0.7)}s`, animationDuration: `480ms, ${6 + (idx % 4)}s`, transformOrigin: `${l.x}px ${l.y}px` }}
                onPointerEnter={show} onFocus={show} onBlur={() => { setHot(undefined); onTip(undefined); }}>
                <circle cx={l.x} cy={l.y} r={l.r} fill={loading ? `url(#${uid}-d)` : `url(#${uid}-${big ? 'big' : 'small'})`} stroke={hot === c.id ? 'var(--tg-ink)' : 'none'} strokeWidth="2" />
                {!loading && img && l.r >= 6 && <>
                  <clipPath id={`${uid}-c${idx}`}><circle cx={l.x} cy={l.y} r={logo / 2} /></clipPath>
                  <circle cx={l.x} cy={l.y} r={logo / 2} fill="var(--tg-card)" />
                  <image href={img} x={l.x - logo / 2} y={l.y - logo / 2} width={logo} height={logo} clipPath={`url(#${uid}-c${idx})`} preserveAspectRatio="xMidYMid slice" />
                </>}
                {!loading && !img && fits && <text x={l.x} y={l.y + size / 3} textAnchor="middle" className="tg-bubble-sym" style={{ fontSize: size, fill: big ? `var(--tg-side-${k}-ink)` : 'var(--tg-ink)' }}>{c.symbol}</text>}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/** The popup for one coin (Samuel, 12 Dec): logo, name, weight, price and change since lock. */
function CoinTip({ t, prices, proven, width }: { t: Tip; prices?: Prices; proven: boolean; width: number }) {
  const p = prices?.coins[t.c.id], left = Math.min(Math.max(8, t.x - 110), Math.max(8, width - 228)), above = t.y - t.r > 120;
  return (
    <div className="tg-tip tg-coin-tip" style={{ left, top: above ? t.y - t.r - 8 : t.y + t.r + 8, transform: above ? 'translateY(-100%)' : undefined }} role="status">
      <div className="tg-row">{p?.image && <img src={p.image} alt="" width={28} height={28} style={{ borderRadius: '50%' }} />}<div><b>{t.c.name}</b><p className="tg-mono tg-small tg-muted">{t.c.symbol} · side {t.n === 0 ? 'A' : 'B'}</p></div></div>
      <div className="tg-tip-row"><span>Weight in basket</span><b>{(t.c.w / 100).toFixed(1)}%</b></div>
      {p && <div className="tg-tip-row"><span>Price now</span><b>${p.usd.toLocaleString('en-US', { maximumSignificantDigits: 5 })}</b></div>}
      {t.c.change !== undefined && <div className="tg-tip-row tg-tip-gap"><span>Since lock{proven ? ', proven' : ', estimate'}</span><b>{t.c.change >= 0 ? '+' : '−'}{(Math.abs(t.c.change) * 100).toFixed(2)}%</b></div>}
      <p className="tg-small tg-faint">Data by CoinGecko API</p>
    </div>
  );
}

export function LineupCard({ m, prices, race, error }: { m: Market; prices?: Prices; race?: Race; error?: string }) {
  const [hot, setHot] = useState<string>(), [view, setView] = useState<'bubbles' | 'table'>('bubbles'), [tip, setTip] = useState<Tip>();
  const sides = ([0, 1] as const).map(n => ({ n, coins: coinsOf(m, n, prices, race), label: n === 0 ? m.a.label : m.b.label }));
  const proven = !!race?.proven, wells = useRef<(HTMLDivElement | null)[]>([]);
  return (
    <Card order={4} icon="bubbles" title="Line-ups" sub="Each coin's weight in its basket. Weights capped at 25%, committed at creation."
      right={<div className="tg-seg" role="group" aria-label="Show line-ups as">{(['bubbles', 'table'] as const).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v.toUpperCase()}</button>)}</div>}>
      {error && !prices && <p className="tg-error" style={{ marginBottom: 'var(--tg-s-3)' }}>Prices didn&apos;t load. Weights are shown; changes will appear when prices return.</p>}
      {view === 'bubbles' ? (
        <div className="tg-lineup">
          {sides.map(({ n, coins, label }) => (
            <div key={n} ref={el => { wells.current[n] = el; }} className="tg-well" style={{ padding: 'var(--tg-s-4)', position: 'relative' }}>
              <div className="tg-spread" style={{ marginBottom: 'var(--tg-s-2)' }}><span className="tg-row tg-caps"><Badge side={n} />{label}</span><span className="tg-mono tg-small tg-muted">{coins.length} coins</span></div>
              <Pack coins={coins} n={n} hot={hot} setHot={setHot} loading={!prices && !error} prices={prices} onTip={t => setTip(t)} />
              {tip && tip.n === n && <CoinTip t={{ ...tip, x: tip.x + 16, y: tip.y + 44 }} prices={prices} proven={proven} width={(wells.current[n]?.clientWidth ?? 400) - 32} />}
            </div>
          ))}
        </div>
      ) : (
        <div className="tg-lineup">
          {sides.map(({ n, coins, label }) => (
            <table key={n} className="tg-table">
              <caption className="tg-table-cap"><span className="tg-row tg-caps"><Badge side={n} />{label}</span></caption>
              <thead><tr><th className="tg-caps">Coin</th><th className="tg-caps">Weight</th><th className="tg-caps">Since lock</th></tr></thead>
              <tbody>{coins.map(c => (
                <tr key={c.id}>
                  <td>{prices?.coins[c.id]?.image && <img src={prices.coins[c.id].image} alt="" loading="lazy" />}<b>{c.symbol}</b> <span className="tg-muted tg-small">{c.name}</span></td>
                  <td className="tg-mono"><span className="tg-wbar" aria-hidden="true"><i style={{ width: `${(c.w / 2500) * 100}%`, background: `var(--tg-side-${n === 0 ? 'a' : 'b'})` }} /></span>{(c.w / 100).toFixed(1)}%</td>
                  <td className="tg-mono">{c.change === undefined ? <span className="tg-faint">·</span> : `${arrow(c.change)}%`}</td>
                </tr>
              ))}</tbody>
            </table>
          ))}
        </div>
      )}
      <div className="tg-spread tg-note">
        <span>▲▼ change since lock, {proven ? 'from the proven final prices' : 'estimate'} · <Attribution /></span>
        <a className="tg-link" href={`https://solscan.io/account/${m.address}?cluster=devnet`} target="_blank" rel="noopener">Weights stored in the market account <Ext /></a>
      </div>
    </Card>
  );
}
