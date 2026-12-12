/** Tug's own icon set (design system components.md §2): 20×20, 2px strokes in ink, fills in team colours. */
const A = 'var(--tg-side-a)', B = 'var(--tg-side-b)', INK = 'var(--tg-ink)';
const s = { fill: 'none', stroke: INK, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const DRAW = {
  rope: <><rect x="1" y="8" width="7" height="4" rx="1" fill={A} /><rect x="12" y="8" width="7" height="4" rx="1" fill={B} /><rect x="7.5" y="6.5" width="5" height="7" rx="1.5" fill={INK} /></>,
  chart: <><polyline points="2,15 7,10 11,12 18,4" {...s} stroke={A} /><polyline points="2,6 7,9 12,7 18,14" {...s} stroke={B} /></>,
  bubbles: <><circle cx="7" cy="8" r="5" fill={A} /><circle cx="14" cy="13" r="4" fill={B} /><circle cx="15" cy="4.5" r="2" fill={INK} /></>,
  pool: <><rect x="3" y="6" width="6" height="11" rx="1" fill={A} /><rect x="11" y="9" width="6" height="8" rx="1" fill={B} /></>,
  flag: <><path d="M5 18V2" {...s} /><path d="M5 3h10l-3 3.5 3 3.5H5" {...s} /></>,
  seal: <><path d="M10 1.5l2 1.6 2.5-.4.9 2.4 2.4.9-.4 2.5 1.6 2-1.6 2 .4 2.5-2.4.9-.9 2.4-2.5-.4-2 1.6-2-1.6-2.5.4-.9-2.4-2.4-.9.4-2.5L1.5 10l1.6-2-.4-2.5 2.4-.9.9-2.4 2.5.4z" {...s} strokeWidth={1.6} /><path d="M6.5 10l2.5 2.5 4.5-5" {...s} /></>,
  clock: <><circle cx="10" cy="10" r="8" {...s} /><path d="M10 5v5l3 2" {...s} /></>,
  bet: <><rect x="2" y="4" width="16" height="12" rx="2" {...s} /><path d="M2 8h16" {...s} /></>,
  list: <><path d="M4 5h12M4 10h12M4 15h8" {...s} /></>,
};

export type IconName = keyof typeof DRAW;

export function Icon({ name }: { name: IconName }) {
  return <span className="tg-tile" aria-hidden="true"><svg viewBox="0 0 20 20">{DRAW[name]}</svg></span>;
}

/** Opens elsewhere: a small box with an arrow leaving it. Replaces the ↗ glyph (Samuel, 12 Dec). */
export const Ext = () => (
  <svg className="tg-ext" viewBox="0 0 12 12" aria-hidden="true"><path d="M7 1.5h3.5V5M10.5 1.5 5.5 6.5M9 7.5v3H1.5V3h3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/** USDC's mark, drawn small for the wallet chip. */
export const UsdcMark = () => (
  <svg className="tg-usdc" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#2775CA" />
    <path d="M9.2 5.6a7 7 0 0 0 0 12.8M14.8 5.6a7 7 0 0 1 0 12.8" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" />
    <path d="M14.1 9.4c-.3-.9-1.1-1.4-2.1-1.4-1.3 0-2.2.7-2.2 1.7 0 2.3 4.6 1.3 4.6 3.9 0 1.1-1 1.9-2.4 1.9-1.1 0-2-.6-2.3-1.6M12 6.6v1.4M12 15.6V17" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

/** The check used on proof pills and passed checks. */
export const Check = ({ width = 2.4 }: { width?: number }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="var(--tg-proven-ink)" strokeWidth={width} strokeLinecap="square" /></svg>
);
