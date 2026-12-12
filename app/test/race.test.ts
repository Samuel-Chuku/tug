import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRace, pinFinal, sideReturns, yDomain } from '../lib/race.ts';

const side = (ids: string[], weights: number[]) => ({ label: 'x', ids, weights });
const near = (x: number | undefined, y: number) => assert.ok(x !== undefined && Math.abs(x - y) < 1e-12, `${x} != ${y}`);

test('a side return is the weighted sum of each coin moving from its starting price', () => {
  const s = side(['p', 'q'], [7_500, 2_500]), charts = { p: [[100, 11]], q: [[100, 18]] } as any;
  near(sideReturns(s, [10, 20], charts, [100])[0], 0.75 * 0.1 + 0.25 * -0.1); // hand-computed: +5%
});

test('prices carry forward, and a coin with no price yet blanks the sample', () => {
  const s = side(['p', 'q'], [5_000, 5_000]), charts = { p: [[100, 12], [400, 8]], q: [[250, 10]] } as any;
  const r = sideReturns(s, [10, 10], charts, [200, 300, 500]);
  assert.equal(r[0], undefined); near(r[1], 0.5 * 0.2); near(r[2], 0.5 * -0.2);
  assert.deepEqual(sideReturns(s, [0, 10], charts, [300]), [undefined]); // no starting price
});

test('the race starts at zero, samples every 5 minutes and skips gaps', () => {
  const ten = (p: string) => Array.from({ length: 10 }, (_, i) => `${p}${i}`), w = Array(10).fill(1_000);
  const charts: any = {};
  for (const id of ten('a')) charts[id] = [[0, 1], [600, 1.1]];
  for (const id of ten('b')) charts[id] = [[0, 1], [900, 0.9]];
  const pts = buildRace(side(ten('a'), w), side(ten('b'), w), Array(20).fill(1), charts, 0, 1200);
  assert.deepEqual(pts.map(p => p.t), [0, 300, 600, 900, 1200]);
  near(pts[2].a, 0.1); near(pts[2].b, 0); near(pts[3].b, -0.1);
  assert.deepEqual(pts[0], { t: 0, a: 0, b: 0 });
});

test('the proven result replaces the tail of the estimate', () => {
  const pts = [{ t: 0, a: 0, b: 0 }, { t: 300, a: 0.01, b: 0 }, { t: 600, a: 0.02, b: 0 }];
  assert.deepEqual(pinFinal(pts, { t: 500, a: 0.015, b: -0.001 }), [pts[0], pts[1], { t: 500, a: 0.015, b: -0.001 }]);
});

test('the y axis always shows −1% to +1%, and pads wider moves to the next half point', () => {
  assert.deepEqual(yDomain([]), [-0.01, 0.01]);
  const [lo, hi] = yDomain([{ t: 0, a: 0.012, b: -0.031 }]);
  assert.ok(Math.abs(lo - -0.0375) < 1e-12 && Math.abs(hi - 0.0175) < 1e-12, `${lo} ${hi}`);
});
