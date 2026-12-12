/** The race chart's series (design doc §8.1). Pure functions; display only, never settlement. */
import type { Side } from './tug.ts';

export type Point = { t: number; a: number; b: number };
export type Race = { points: Point[]; start?: number; end: number; lock: number; final?: { t: number; a: number; b: number }; at: number;
  /** Each coin's change since the starting prices: proven final prices once settled, else the latest chart price (estimate). */
  change?: Record<string, number>; proven?: boolean };
/** One coin's chart: [seconds, usd] sorted by time. */
export type Chart = [number, number][];

/** The last price at or before `t`, or undefined. `i` is a moving cursor, so a sweep over rising times is linear. */
function carry(chart: Chart, t: number, cursor: { i: number }): number | undefined {
  while (cursor.i + 1 < chart.length && chart[cursor.i + 1][0] <= t) cursor.i++;
  return chart[cursor.i]?.[0] <= t ? chart[cursor.i][1] : undefined;
}

/** A side's return at each time: Σ w_i × (p_i(t) / p_i(start) − 1). Undefined where any coin has no price yet. */
export function sideReturns(side: Side, start: number[], charts: Record<string, Chart>, times: number[]): (number | undefined)[] {
  const cursors = side.ids.map(() => ({ i: 0 }));
  return times.map(t => {
    let sum = 0;
    for (let k = 0; k < side.ids.length; k++) {
      const p = carry(charts[side.ids[k]] ?? [], t, cursors[k]);
      if (p === undefined || !(start[k] > 0)) return undefined;
      sum += (side.weights[k] / 10_000) * (p / start[k] - 1);
    }
    return sum;
  });
}

/** Samples every `step` seconds from `from` to `to`, keeping times where both sides have a value. Starts at 0, 0. */
export function buildRace(a: Side, b: Side, start: number[], charts: Record<string, Chart>, from: number, to: number, step = 300): Point[] {
  const times: number[] = [];
  for (let t = from + step; t <= to; t += step) times.push(t);
  const ra = sideReturns(a, start.slice(0, 10), charts, times), rb = sideReturns(b, start.slice(10), charts, times);
  const pts: Point[] = [{ t: from, a: 0, b: 0 }];
  times.forEach((t, i) => { if (ra[i] !== undefined && rb[i] !== undefined) pts.push({ t, a: ra[i]!, b: rb[i]! }); });
  return pts;
}

/** Replaces the tail with the proven result, so the end dots sit exactly on it. */
export function pinFinal(points: Point[], final: { t: number; a: number; b: number }): Point[] {
  return [...points.filter(p => p.t < final.t), final];
}

/** Y domain in return units: data min/max padded to the next 0.5% plus 0.25%, always including −1%..+1%. */
export function yDomain(pts: Point[]): [number, number] {
  const vals = pts.flatMap(p => [p.a, p.b]), up = (v: number) => Math.ceil(v / 0.005 - 1e-9) * 0.005, down = (v: number) => Math.floor(v / 0.005 + 1e-9) * 0.005;
  return [Math.min(-0.01, down(Math.min(0, ...vals)) - 0.0025), Math.max(0.01, up(Math.max(0, ...vals)) + 0.0025)];
}
