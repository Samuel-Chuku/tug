/** Diagrams and screenshots for the how-it-works guide. Hand-built SVG in theme colours; no lime (nothing here is a proven value). */
import type { ReactNode } from 'react';

const T = { ink: 'var(--tg-ink)', ink2: 'var(--tg-ink-2)', ink3: 'var(--tg-ink-3)', line: 'var(--tg-line)', strong: 'var(--tg-line-strong)', sunk: 'var(--tg-card-sunk)', card: 'var(--tg-card)', a: 'var(--tg-side-a)', b: 'var(--tg-side-b)', band: 'var(--tg-band)', bandInk: 'var(--tg-band-ink)' };

export function Figure({ caption, children, wide }: { caption: ReactNode; children: ReactNode; wide?: boolean }) {
  return <figure className={`tg-fig${wide ? ' tg-fig-wide' : ''}`}><div className="tg-fig-body">{children}</div><figcaption>{caption}</figcaption></figure>;
}

/** A real screenshot of the app, in the reader's theme. */
export function Shot({ name, alt, w, h }: { name: string; alt: string; w: number; h: number }) {
  return (
    <>
      <img className="tg-shot tg-shot-light" src={`/guide/${name}-light.webp`} alt={alt} width={w} height={h} loading="lazy" decoding="async" />
      <img className="tg-shot tg-shot-dark" src={`/guide/${name}-dark.webp`} alt="" aria-hidden="true" width={w} height={h} loading="lazy" decoding="async" />
    </>
  );
}

const Label = ({ x, y, children, anchor = 'start', size = 14, weight = 500, fill = T.ink, mono }: { x: number; y: number; children: ReactNode; anchor?: 'start' | 'middle' | 'end'; size?: number; weight?: number; fill?: string; mono?: boolean }) => (
  <text x={x} y={y} textAnchor={anchor} fontSize={size} fontWeight={weight} fill={fill} fontFamily={mono ? 'var(--tg-font-mono)' : 'var(--tg-font)'}>{children}</text>
);

/** Two markets on one clock: betting for 6 h, then a 6 h race between two proofs. */
export function TimelineDiagram() {
  const x = (h: number) => 104 + h * 25, row = (y: number, start: number, name: string) => (
    <g>
      <Label x={0} y={y + 23} size={14} weight={600} fill={T.ink2}>{name}</Label>
      <rect x={x(start) + 2} y={y} width={146} height={36} rx={8} fill={T.card} stroke={T.strong} />
      <Label x={x(start + 3)} y={y + 23} anchor="middle" size={14} weight={600}>Betting</Label>
      <rect x={x(start + 6) + 2} y={y} width={146} height={36} rx={8} fill={T.band} />
      <Label x={x(start + 9)} y={y + 23} anchor="middle" size={14} weight={600} fill={T.bandInk}>Race</Label>
    </g>
  );
  return (
    <svg viewBox="0 0 584 300" role="img" aria-labelledby="tl-t" className="tg-diagram">
      <title id="tl-t">Each market takes bets for 6 hours, locks, then races for 6 hours. Starting prices are proven at lock, final prices at the end. The next market takes bets while this one races.</title>
      {[0, 6, 12, 18].map(h => <g key={h}><line x1={x(h)} x2={x(h)} y1={8} y2={136} stroke={T.strong} strokeDasharray="3 4" /><Label x={x(h)} y={158} anchor="middle" size={13} mono fill={T.ink2}>{['06:00', '12:00', '18:00', '00:00'][h / 6]}</Label></g>)}
      {row(24, 0, 'This market')}
      {row(84, 6, 'Next market')}
      {([[6, 'Lock', 'Bets close.', 'Starting prices proven.'], [12, 'End', 'Final prices proven.', 'Settles about 15 min later.']] as const).map(([h, t, d1, d2], i) => (
        <g key={t}>
          <line x1={x(h)} x2={x(h)} y1={168} y2={186 + i * 56} stroke={T.ink} strokeWidth={2} />
          <circle cx={x(h)} cy={190 + i * 56} r={6} fill={T.ink} />
          <Label x={x(h) - 16} y={196 + i * 56} anchor="end" size={15} weight={700}>{`${t} · ${d1}`}</Label>
          <Label x={x(h) - 16} y={218 + i * 56} anchor="end" size={14} fill={T.ink2}>{d2}</Label>
        </g>
      ))}
    </svg>
  );
}

/** CoinGecko → Reclaim → keeper → Solana program, and what the program checks. */
export function ProofFlowDiagram() {
  const box = (x: number, title: string, sub: string, dark?: boolean) => (
    <g>
      <rect x={x} y={20} width={150} height={76} rx={12} fill={dark ? T.band : T.sunk} stroke={dark ? 'none' : T.line} />
      <Label x={x + 75} y={52} anchor="middle" size={15} weight={650} fill={dark ? T.bandInk : T.ink}>{title}</Label>
      <Label x={x + 75} y={74} anchor="middle" size={12} fill={dark ? T.bandInk : T.ink2}>{sub}</Label>
    </g>
  );
  const arrow = (x: number, label: string) => (
    <g>
      <line x1={x + 154} x2={x + 196} y1={58} y2={58} stroke={T.ink} strokeWidth={2} />
      <path d={`M${x + 190} 52 l8 6 l-8 6`} fill="none" stroke={T.ink} strokeWidth={2} />
      <Label x={x + 175} y={118} anchor="middle" size={11} fill={T.ink2}>{label}</Label>
    </g>
  );
  const checks = ['Signed by a listed attestor', 'Exactly this market\'s 20 coins', 'Made within 15 min of the boundary', 'Earlier than any other proof'];
  return (
    <svg viewBox="0 0 800 260" role="img" aria-labelledby="pf-t" className="tg-diagram">
      <title id="pf-t">CoinGecko answers the price request, a Reclaim attestor signs what it saw, the keeper submits the signed proof, and the Solana program checks it before storing the prices.</title>
      {box(0, 'CoinGecko API', '20 prices, one request')}
      {arrow(0, 'real response')}
      {box(200, 'Reclaim attestor', 'signs what it saw')}
      {arrow(200, 'signed proof')}
      {box(400, 'Tug keeper', 'submits the proof')}
      {arrow(400, 'transaction')}
      {box(600, 'Solana program', 'checks, then stores', true)}
      <path d="M675 100 v24" stroke={T.ink} strokeWidth={2} />
      <rect x={471} y={128} width={327} height={124} rx={12} fill={T.card} stroke={T.strong} />
      {checks.map((c, i) => (
        <g key={c}>
          <circle cx={494} cy={154 + i * 26} r={8} fill={T.ink} />
          <path d={`M490 ${154 + i * 26} l3 3 l5 -6`} fill="none" stroke={T.card} strokeWidth={2} strokeLinecap="round" />
          <Label x={512} y={159 + i * 26} size={13}>{c}</Label>
        </g>
      ))}
      <Label x={0} y={160} size={13} weight={650}>The API key is never in the proof.</Label>
      <Label x={0} y={182} size={12} fill={T.ink2}>It travels in a private header that the</Label>
      <Label x={0} y={200} size={12} fill={T.ink2}>attestor uses but never reveals.</Label>
    </svg>
  );
}

/** Weighted return: three example coins and how much each adds to the basket. */
export function ReturnDiagram() {
  const rows: [string, number, number][] = [['Coin 1', 0.5, 3], ['Coin 2', 0.3, 1], ['Coin 3', 0.2, -2]];
  const zero = 360, k = 70, total = rows.reduce((s, [, w, r]) => s + w * r, 0);
  const fmt = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}%`;
  return (
    <svg viewBox="0 0 600 230" role="img" aria-labelledby="rd-t" className="tg-diagram">
      <title id="rd-t">Example: three coins weighted 50, 30 and 20 percent move +3, +1 and −2 percent. They add +1.50, +0.30 and −0.40 points, so the basket returns +1.40 percent.</title>
      <Label x={0} y={18} size={12} fill={T.ink3} weight={600}>COIN · WEIGHT · MOVE</Label>
      <Label x={600} y={18} anchor="end" size={12} fill={T.ink3} weight={600}>ADDS</Label>
      <line x1={zero} x2={zero} y1={28} y2={196} stroke={T.strong} strokeDasharray="3 4" />
      {rows.map(([name, w, r], i) => {
        const y = 40 + i * 44, c = w * r;
        return (
          <g key={name}>
            <Label x={0} y={y + 18} size={14} weight={600}>{name}</Label>
            <Label x={74} y={y + 18} size={13} mono fill={T.ink2}>{`${w * 100}% × ${fmt(r)}`}</Label>
            <rect x={c >= 0 ? zero : zero + c * k} y={y + 4} width={Math.abs(c) * k} height={20} rx={2} fill={c >= 0 ? T.b : T.a} />
            <Label x={600} y={y + 18} anchor="end" size={14} mono weight={600}>{fmt(c)}</Label>
          </g>
        );
      })}
      <line x1={0} x2={600} y1={176} y2={176} stroke={T.line} />
      <Label x={0} y={210} size={15} weight={700}>Basket return</Label>
      <rect x={zero} y={192} width={total * k} height={24} rx={2} fill={T.ink} />
      <Label x={600} y={210} anchor="end" size={16} mono weight={700}>{fmt(total)}</Label>
    </svg>
  );
}

/** 60 on A, 40 on B, B wins: fee off the top, the rest to B's bets by size. */
export function PayoutDiagram({ fee }: { fee: number }) {
  const W = 600, s = W / 100, rest = 100 - fee, yours = (10 * rest) / 40;
  return (
    <svg viewBox="0 0 600 280" role="img" aria-labelledby="pd-t" className="tg-diagram">
      <title id="pd-t">{`Example: 60 USDC on A and 40 on B. B wins. The ${fee} USDC fee comes off the 100 USDC pool, and the other ${rest} goes to B's bets. A 10 USDC bet is a quarter of B's side, so it gets ${yours.toFixed(2)} USDC.`}</title>
      <Label x={0} y={16} size={12} fill={T.ink3} weight={600}>THE POOL · 100 USDC</Label>
      <rect x={0} y={26} width={60 * s - 2} height={36} rx={2} fill={T.a} />
      <rect x={60 * s} y={26} width={40 * s} height={36} rx={2} fill={T.b} />
      <Label x={12} y={50} size={14} weight={650} fill="var(--tg-side-a-ink)">A · 60 USDC</Label>
      <Label x={60 * s + 12} y={50} size={14} weight={650} fill="var(--tg-side-b-ink)">B · 40 USDC · wins</Label>
      <path d="M300 74 v26" stroke={T.ink} strokeWidth={2} /><path d="M294 94 l6 8 l6 -8" fill="none" stroke={T.ink} strokeWidth={2} />
      <Label x={0} y={124} size={12} fill={T.ink3} weight={600}>{`AFTER THE ${fee}% FEE`}</Label>
      <defs><pattern id="pd-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill={T.sunk} /><line x1="0" y1="0" x2="0" y2="6" stroke={T.ink3} strokeWidth="2" /></pattern></defs>
      <rect x={0} y={134} width={fee * s * 2} height={36} rx={2} fill="url(#pd-hatch)" stroke={T.strong} />
      <rect x={fee * s * 2 + 2} y={134} width={W - fee * s * 2 - 2} height={36} rx={2} fill={T.b} />
      <Label x={fee * s * 2 + 14} y={158} size={14} weight={650} fill="var(--tg-side-b-ink)">{`${rest} USDC shared by B's bets`}</Label>
      <Label x={0} y={190} size={12} fill={T.ink2}>{`fee ${fee}`}</Label>
      <Label x={0} y={226} size={12} fill={T.ink3} weight={600}>YOUR 10 USDC IS 1/4 OF B&apos;S SIDE</Label>
      {[0, 1, 2, 3].map(i => <rect key={i} x={i * 150} y={236} width={146} height={36} rx={2} fill={i === 0 ? T.ink : T.sunk} stroke={i === 0 ? 'none' : T.line} />)}
      <Label x={14} y={260} size={14} weight={700} fill={T.card} mono>{`${yours.toFixed(2)} USDC`}</Label>
      <Label x={164} y={260} size={13} fill={T.ink2}>other bets on B</Label>
    </svg>
  );
}
