/** Builds the two baskets of a market (design doc §4.2). */
import type { Coin } from './coingecko.ts';

export const SIZE = 10;
/** A coin whose price stayed inside 2% all week is tracking something, such as a dollar or a yield. */
const MIN_RANGE = 1.02;
const CAP = 0.25, MIN_VOLUME = 1_000_000, ID = /^[a-z0-9-]{1,40}$/;

/** Market-cap weights, each capped at 25%, as basis points that sum to exactly 10,000. */
export function weights(caps: number[]): number[] {
  if (caps.length < 4 || caps.some(c => !(c > 0))) throw new Error('weights need at least 4 positive market caps');
  const w = caps.map(c => c / caps.reduce((a, b) => a + b, 0));
  const capped = new Set<number>();
  for (let round = 0; round < caps.length; round++) {
    const over = w.map((x, i) => i).filter(i => !capped.has(i) && w[i] > CAP);
    if (!over.length) break;
    over.forEach(i => { capped.add(i); w[i] = CAP; });
    const free = w.map((_, i) => i).filter(i => !capped.has(i));
    const room = 1 - CAP * capped.size, sum = free.reduce((a, i) => a + w[i], 0);
    free.forEach(i => { w[i] = (w[i] / sum) * room; });
  }
  const bps = w.map(x => Math.max(1, Math.min(2_500, Math.floor(x * 10_000))));
  // Hand out the rounding remainder one point at a time, largest fraction first.
  let left = 10_000 - bps.reduce((a, b) => a + b, 0);
  const order = w.map((x, i) => ({ i, frac: x * 10_000 - Math.floor(x * 10_000) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let n = 0; left !== 0 && n < 1_000; n++) {
    const { i } = order[n % order.length], step = Math.sign(left);
    if (bps[i] + step >= 1 && bps[i] + step <= 2_500) { bps[i] += step; left -= step; }
  }
  if (left !== 0) throw new Error('weights do not sum to 10,000');
  return bps;
}

export function moves(c: Coin): boolean {
  const p = (c.sparkline_in_7d?.price ?? []).filter(x => x > 0);
  return p.length < 24 || Math.max(...p) / Math.min(...p) >= MIN_RANGE; // too new to judge: keep it
}

/** Drops denied, illiquid, flat and unusable coins, then coins in both lists, then takes the top 10 of each. */
export function pickBaskets(a: Coin[], b: Coin[], denied: ReadonlySet<string>): { a: Coin[]; b: Coin[] } | undefined {
  const usable = (c: Coin) => ID.test(c.id) && !denied.has(c.id) && (c.total_volume ?? 0) >= MIN_VOLUME && (c.market_cap ?? 0) > 0 && (c.current_price ?? 0) > 0 && moves(c);
  const A = a.filter(usable), B = b.filter(usable);
  const inA = new Set(A.map(c => c.id)), inB = new Set(B.map(c => c.id));
  const topA = A.filter(c => !inB.has(c.id)).slice(0, SIZE), topB = B.filter(c => !inA.has(c.id)).slice(0, SIZE);
  return topA.length === SIZE && topB.length === SIZE ? { a: topA, b: topB } : undefined;
}
