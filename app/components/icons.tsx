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

/** The check used on proof pills and passed checks. */
export const Check = ({ width = 2.4 }: { width?: number }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="var(--tg-proven-ink)" strokeWidth={width} strokeLinecap="square" /></svg>
);
