import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSigner, type Address } from '@solana/kit';
// @ts-ignore: the on-chain tests' own encoders, written separately, so the two check each other
import * as onchain from '../../tests/lib.mjs';
import { moves, pickBaskets, weights } from '../src/lib/basket.ts';
import { fileBudget } from '../src/lib/budget.ts';
import { env, parseLockHours, redact } from '../src/lib/env.ts';
import { checkProof, type Proof } from '../src/lib/proof.ts';
import * as tug from '../src/lib/tug.ts';
import { ensureMarket, marketId, SIX_H, slotToCreate, type MakerDeps } from '../src/market-maker.ts';
import { makeSnapshotter, nextStep, type SnapDeps } from '../src/snapshotter.ts';
import { DUELS } from '../src/duels.ts';
import { outcome } from '../src/lib/chain.ts';
import { makeSeeder, starterStake, type SeedDeps } from '../src/seeder.ts';

const IDS: string[] = onchain.SAMPLE_IDS;
const at = (iso: string) => Date.parse(iso) / 1000;
const LOCK = at('2026-12-13T12:00:00Z');
const side = (ids: string[]): tug.Side => ({ label: 'x', ids, weights: Array(10).fill(1000) });
const market = (over: Partial<tug.Market> = {}): tug.Market => ({
  address: 'M' as Address, id: 1n, state: 0, lockTs: LOCK, endTs: LOCK + SIX_H, a: side(IDS.slice(0, 10)), b: side(IDS.slice(10)), paramsHash: '', openTs: 0, openSubmitter: '' as Address,
  closeTs: 0, closeSubmitter: '' as Address, poolA: 1n, poolB: 1n, feePaid: 0n, winner: 255, rA: 0n, rB: 0n, claimsLeft: 0, ...over,
});
const CFG = { toleranceS: 900, voidGraceS: 7200, attestors: [], treasury: '' };

// ---- matching the program and the real proof

test('the request string matches the real proof byte for byte', () => {
  assert.equal(tug.priceParameters([...IDS].reverse()), onchain.sampleParameters());
  assert.equal('0x' + tug.paramsHash(IDS), onchain.paramsHash(onchain.sampleParameters()));
});

test('instructions and addresses match the on-chain tests', async () => {
  const k = await generateKeyPairSigner(), [config] = await onchain.configPda(), [m] = await onchain.marketPda(7);
  const vault = await onchain.vaultPda(m), buf = await onchain.bufferPda(m, k.address, 1), a = side(IDS.slice(0, 10)), b = side(IDS.slice(10));
  const same = (mine: any, theirs: any) => {
    assert.deepEqual(Buffer.from(mine.data), Buffer.from(theirs.data));
    assert.deepEqual(mine.accounts.map((x: any) => [x.address, x.role]), theirs.accounts.map((x: any) => [x.address, x.role]));
  };
  same(await tug.createMarketIx(k, { id: 7, a, b, lockTs: 5, endTs: 9 }), onchain.createMarketIx(k, config, m, vault, tug.USDC, { id: 7, a, b, paramsHash: onchain.paramsHash(tug.priceParameters(IDS)), lockTs: 5, endTs: 9 }));
  same(await tug.initBufferIx(k, m, 1, 2000), onchain.initBufferIx(k, config, m, buf, 1, 2000));
  same(await tug.writeBufferIx(k, m, 1, 900, Buffer.from('abc')), onchain.writeBufferIx(k, config, buf, 900, Buffer.from('abc')));
  same(await tug.closeBufferIx(k, m, 1), onchain.closeBufferIx(k, buf, 1));
  same(await tug.submitSnapshotIx(k, m, 1), onchain.submitIx(k, config, m, buf, 1));
  same(await tug.voidIfStaleIx(m), onchain.voidIx(config, m));
  const s = k.address, ata = await tug.ataPda(s);
  same(await tug.settleIx(market({ address: m, openSubmitter: s, closeSubmitter: s }), s), onchain.settleIx(config, m, vault, ata, ata, ata));
  same(await tug.claimIx(k, m), onchain.claimIx(k, m, vault, await onchain.positionPda(m, s), ata));
  same(await tug.refundIx(k, m), onchain.refundIx(k, m, vault, await onchain.positionPda(m, s), ata));
  same(await tug.enterIx(k, m, 1, 5n), onchain.enterIx(k, config, m, vault, await onchain.positionPda(m, s), ata, 1, 5));
  const claim = { ...onchain.baseClaim(), context: onchain.context({ body: '{}' }), signature: '0x' + '1b'.repeat(65) };
  assert.deepEqual(tug.encodeClaim(claim), onchain.encodeClaim(claim));
  const params = { feeBps: 200, reward: 1, tolerance: 900, grace: 7200, min: 1, max: 2, short: true };
  const mine = await tug.initConfigIx(k, { keeper: s, treasury: s, attestors: [onchain.SAMPLE_ATTESTOR], params });
  same(mine, onchain.initConfigIx(k, config, tug.USDC, await onchain.programDataPda(), { keeper: s, treasury: s, attestors: [onchain.SAMPLE_ATTESTOR], params }));
  same(await tug.setParamsIx(k, params), onchain.setParamsIx(k, config, params));
});

test('accounts decode correctly', async () => {
  const k = (await generateKeyPairSigner()).address;
  const m = tug.decodeMarket('x' as Address, onchain.marketData({ id: 9, lockTs: 100, endTs: 200, ids: IDS, paramsHash: '0x' + 'ab'.repeat(32), bump: 1 }));
  assert.deepEqual([m.id, m.state, m.lockTs, m.endTs, m.openTs, m.closeTs, m.claimsLeft, m.paramsHash], [9n, 0, 100, 200, 0, 0, 0, 'ab'.repeat(32)]);
  assert.deepEqual([...m.a.ids, ...m.b.ids], IDS); assert.deepEqual(m.b.weights, Array(10).fill(1000));
  const c = tug.decodeConfig(onchain.configData({ keeper: k, attestors: [onchain.SAMPLE_ATTESTOR], bump: 3 }));
  assert.deepEqual([c.keeper, c.attestors, c.toleranceS, c.voidGraceS, c.paused], [k, [onchain.SAMPLE_ATTESTOR], 900, 7200, false]);
  assert.deepEqual(c.params, { feeBps: 200, reward: 250_000, tolerance: 900, grace: 7200, min: 1, max: 1e9, short: true });
});

// ---- baskets and schedule

test('weights sum to 10,000, never exceed 25%, and keep the market-cap order', () => {
  for (let n = 0; n < 500; n++) {
    const caps = Array.from({ length: 10 }, () => 10 ** (Math.random() * 6)).sort((a, b) => b - a), w = weights(caps);
    assert.equal(w.reduce((a, b) => a + b), 10_000);
    assert.ok(w.every((x, i) => x >= 1 && x <= 2500 && (i === 0 || x <= w[i - 1] + 1)), JSON.stringify(w));
  }
  assert.deepEqual(weights(Array(10).fill(5)), Array(10).fill(1000));
});

test('baskets drop denied, illiquid, unpriced and shared coins, and need 10 each', () => {
  const coins = (p: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, symbol: '', market_cap: 1000 - i, total_volume: 2e6, current_price: 1 }));
  const A = coins('a', 14), B = coins('b', 12), shared = { ...A[0], id: 'both' };
  A[1].total_volume = 999_999; A[2].current_price = null as any; A[3].id = 'Bad_ID';
  const r = pickBaskets([shared, ...A], [shared, ...B], new Set(['a0']))!;
  assert.deepEqual(r.a.map(c => c.id), ['a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12', 'a13']);
  assert.deepEqual(r.b.map(c => c.id), B.slice(0, 10).map(c => c.id));
  assert.equal(pickBaskets(A.slice(0, 13), B, new Set(['a0'])), undefined);
  for (const d of DUELS) for (const s of [d.a, d.b]) assert.ok(s.label.length <= 24);
});

test('coins that barely move are dropped', () => {
  const base = { id: 'x', symbol: '', market_cap: 1, total_volume: 2e6, current_price: 1 }, week = (lo: number, hi: number) => ({ ...base, sparkline_in_7d: { price: Array.from({ length: 168 }, (_, i) => (i % 2 ? lo : hi)) } });
  assert.equal(moves(week(1, 1.004)), false); assert.equal(moves(week(1, 1.035)), true); assert.equal(moves(base), true); assert.equal(moves({ ...base, sparkline_in_7d: { price: [1, 1] } }), true);
});

test('starter bets need two wallets', () => {
  const old = { ...process.env };
  try {
    delete process.env.SEED_KEYPAIR_PATH; delete process.env.SEED_KEYPAIR_PATH_2; assert.equal(env.seedKeypairs(), undefined);
    process.env.SEED_KEYPAIR_PATH = '/a'; assert.throws(() => env.seedKeypairs()); process.env.SEED_KEYPAIR_PATH_2 = '/a'; assert.throws(() => env.seedKeypairs());
    process.env.SEED_KEYPAIR_PATH_2 = '/b'; assert.deepEqual(env.seedKeypairs(), ['/a', '/b']);
  } finally { process.env = old; }
});

test('market ids and lock times follow the schedule', () => {
  assert.equal(marketId(LOCK), 202612132); assert.equal(marketId(at('2026-12-14T00:00:00Z')), 202612140); assert.equal(marketId(LOCK + 7, 4), 202612134);
  const all = [0, 6, 12, 18];
  assert.equal(slotToCreate(LOCK - SIX_H, all), LOCK);      // opens the moment the previous one locks
  assert.equal(slotToCreate(LOCK - 1200, all), LOCK);
  assert.equal(slotToCreate(LOCK - 599, all), undefined);   // too little time left to enter
  assert.equal(slotToCreate(LOCK - SIX_H, [12]), LOCK); assert.equal(slotToCreate(LOCK, [12]), undefined); assert.equal(slotToCreate(LOCK, []), undefined);
  assert.deepEqual(parseLockHours('18, 0,6,12'), all); assert.deepEqual(parseLockHours('12'), [12]); assert.deepEqual(parseLockHours(''), []);
  for (const bad of ['7', 'x', '0,,6x']) assert.throws(() => parseLockHours(bad));
});

test('running the market maker twice creates one market', async () => {
  let made: tug.Market | undefined, creates = 0; const alerts: string[] = [];
  const d: MakerDeps = {
    now: () => 0, getMarket: async () => made, buildDuel: async () => ({ a: side(IDS.slice(0, 10)), b: side(IDS.slice(10)) }),
    create: async m => { creates++; made = market({ a: m.a, b: m.b, paramsHash: tug.paramsHash([...m.a.ids, ...m.b.ids]) }); return 'tx'; }, alert: async t => { alerts.push(t); },
  };
  assert.equal(await ensureMarket(d, LOCK), 'created'); assert.equal(await ensureMarket(d, LOCK), 'exists');
  assert.equal(creates, 1); assert.equal(alerts.length, 1);
});

// ---- snapshots

test('each market gets the right step at the right time', () => {
  const E = LOCK + SIX_H, opened = { openTs: LOCK + 90 }, both = { ...opened, closeTs: E + 90 };
  const step = (o: Partial<tug.Market>, now: number) => { const s = nextStep(market(o), now, CFG); return s.do === 'snapshot' ? (s.kind ? 'close' : 'open') : s.do; };
  for (const [o, now, want] of [
    [{}, LOCK - 1, 'wait'], [{}, LOCK + 119, 'wait'], [{}, LOCK + 120, 'open'], [{}, LOCK + 840, 'open'], [{}, LOCK + 841, 'wait'], [{}, LOCK + 7200, 'wait'], [{}, LOCK + 7206, 'void'],
    [{ poolA: 0n }, LOCK + 120, 'wait'], [{ poolB: 0n }, LOCK + 840, 'wait'], [{ poolB: 0n }, LOCK + 7206, 'void'], [{ ...opened, poolB: 0n }, E + 120, 'wait'], [{ ...both, poolB: 0n }, E + 906, 'settle'],
    [opened, LOCK + 200, 'wait'], [opened, E + 119, 'wait'], [opened, E + 120, 'close'], [opened, E + 841, 'wait'], [opened, LOCK + 7206, 'wait'], [opened, E + 7206, 'void'],
    [both, E + 900, 'wait'], [both, E + 905, 'wait'], [both, E + 906, 'settle'], [both, E + 99_999, 'settle'], [{ ...both, state: 1 }, E + 99_999, 'wait'], [{ state: 2 }, LOCK + 99_999, 'wait'],
  ] as [Partial<tug.Market>, number, string][]) assert.equal(step(o, now), want, `${Object.entries(o).join(" ")} at lock+${now - LOCK}`);
});

test('a quick market snapshots from 80 s to 195 s after each boundary and voids after 900 s', () => {
  const Q = 300, E = LOCK + Q, base = { endTs: E }, opened = { ...base, openTs: LOCK + 60 }, both = { ...opened, closeTs: E + 60 };
  const step = (o: Partial<tug.Market>, now: number) => { const s = nextStep(market(o), now, CFG); return s.do === 'snapshot' ? (s.kind ? 'close' : 'open') : s.do; };
  for (const [o, now, want] of [
    [base, LOCK + 79, 'wait'], [base, LOCK + 80, 'open'], [base, LOCK + 195, 'open'], [base, LOCK + 196, 'wait'], [base, LOCK + 905, 'wait'], [base, LOCK + 906, 'void'],
    [opened, E + 79, 'wait'], [opened, E + 80, 'close'], [opened, E + 196, 'wait'], [opened, E + 906, 'void'],
    [both, E + 245, 'wait'], [both, E + 246, 'settle'],
  ] as [Partial<tug.Market>, number, string][]) assert.equal(step(o, now), want, `${Object.entries(o).join(" ")} at lock+${now - LOCK}`);
});

function rig(over: Partial<SnapDeps> = {}) {
  const n = { fetched: 0, submitted: 0, saved: 0 }, alerts: string[] = [], clock = { t: LOCK + 130 };
  let used = 0;
  const d: SnapDeps = {
    now: () => clock.t, budget: { used: () => used, available: () => used < 95, spend: x => (used += x) },
    loadProof: () => undefined, saveProof: () => { n.saved++; }, fetchProof: async () => { n.fetched++; return {} as Proof; }, checkProof: async () => {},
    submit: async () => { n.submitted++; return 'tx'; }, settle: async () => 'tx', void: async () => 'tx', alert: async t => { alerts.push(t); }, ...over,
  };
  return { advance: makeSnapshotter(d), n, alerts, clock, spend: (x: number) => { used += x; } };
}

test('an accepted snapshot is never fetched again', async () => {
  const r = rig();
  await r.advance(market({ openTs: LOCK + 90 }), CFG);
  assert.deepEqual(r.n, { fetched: 0, submitted: 0, saved: 0 });
  await r.advance(market(), CFG);
  assert.deepEqual(r.n, { fetched: 1, submitted: 1, saved: 1 });
});

test('at 95 zkFetches the snapshotter refuses and alerts, once', async () => {
  const r = rig(); r.spend(95);
  for (let i = 0; i < 5; i++) { await r.advance(market(), CFG); r.clock.t += 61; }
  assert.equal(r.n.fetched, 0); assert.equal(r.alerts.length, 1); assert.match(r.alerts[0], /budget is used up \(95/);
});

test('a failing fetch is retried a minute apart, three times at most', async () => {
  let calls = 0; const r = rig({ fetchProof: async () => { calls++; throw new Error('no'); } });
  for (let i = 0; i < 30; i++) { await r.advance(market(), CFG); r.clock.t += 20; }
  assert.equal(calls, 3); assert.match(r.alerts.at(-1)!, /last try/);
});

test('a saved proof is reused, and a bad proof is never submitted', async () => {
  const saved = rig({ loadProof: () => ({}) as Proof }); await saved.advance(market(), CFG);
  assert.deepEqual([saved.n.fetched, saved.n.submitted], [0, 1]);
  const bad = rig({ checkProof: async () => { throw new Error('proof timestamp is -3 s'); } }); await bad.advance(market(), CFG);
  assert.deepEqual([bad.n.fetched, bad.n.saved, bad.n.submitted], [1, 0, 0]);
});

test('a valid proof is resubmitted until it lands, without fetching again', async () => {
  let saved: Proof | undefined, calls = 0, fetched = 0;
  const r = rig({ loadProof: () => saved, saveProof: (_m, _k, p) => { saved = p; }, fetchProof: async () => { fetched++; return {} as Proof; }, submit: async () => { if (++calls < 12) throw new Error('rpc down'); return 'tx'; } });
  for (let i = 0; i < 25; i++) { await r.advance(market(calls >= 12 ? { openTs: 1 } : {}), CFG); r.clock.t += 20; }
  assert.deepEqual([fetched, calls], [1, 12]); assert.match(r.alerts.at(-1)!, /accepted/); assert.equal(r.alerts.length, 2);
});

test('the program is shown a forged copy only after a starting proof is accepted, and a failure never blocks settlement', async () => {
  const sent: string[] = [];
  const ok = rig({ forgery: async m => { sent.push(String(m.id)); } });
  await ok.advance(market(), CFG); // starting proof fetched and accepted
  assert.deepEqual(sent, ['1']);
  const refused = rig({ submit: async () => { throw new Error('program refused'); }, forgery: async m => { sent.push(`bad-${m.id}`); } });
  await refused.advance(market(), CFG);
  assert.deepEqual(sent, ['1']); // no forgery when the real proof did not land
  const closing = rig({ forgery: async m => { sent.push(`close-${m.id}`); } }); closing.clock.t = LOCK + SIX_H + 130;
  await closing.advance(market({ openTs: LOCK + 90 }), CFG);
  assert.deepEqual(sent, ['1']); // never for the final proof
  const broken = rig({ forgery: async () => { throw new Error('rpc down'); } });
  await broken.advance(market(), CFG);
  assert.equal(broken.n.submitted, 1); assert.match(broken.alerts.at(-1)!, /accepted/);
});

test('settle keeps retrying, with growing gaps', async () => {
  let calls = 0; const r = rig({ settle: async () => { calls++; throw new Error('rpc down'); } }); r.clock.t = LOCK + SIX_H + 1000;
  const m = market({ openTs: 1, closeTs: 1 });
  for (let i = 0; i < 180; i++) { await r.advance(m, CFG); r.clock.t += 20; }
  assert.ok(calls >= 5 && calls <= 7, `${calls} tries in an hour`); assert.equal(r.alerts.length, 1);
});

test('a proof for other coins, another time or another attestor is refused locally', async () => {
  // These refusals all come before the signature check, so a made-up proof shows them.
  const b = onchain.baseClaim(), p: Proof = { claimData: { ...b, context: onchain.context({ body: '{}' }), identifier: '0x00' }, signatures: ['0x00'], witnesses: [{ id: onchain.SAMPLE_ATTESTOR, url: '' }] };
  const ts = p.claimData.timestampS, w = { from: ts - 10, to: ts + 890 }, known = [onchain.SAMPLE_ATTESTOR];
  await assert.rejects(checkProof(p, [...IDS.slice(1), 'pepe'], w, known), /different request/);
  await assert.rejects(checkProof(p, IDS, { from: ts + 1, to: ts + 901 }, known), /timestamp is -1 s/);
  await assert.rejects(checkProof(p, IDS, w, ['0x' + '1'.repeat(40)]), /attestor/);
});

// ---- starter bets

function seedRig(over: Partial<SeedDeps> = {}) {
  const bets: string[] = [], got: string[] = [], alerts: string[] = [], clock = { t: LOCK - 3600 }, held = new Map<string, tug.Position>();
  const wallets = [{ address: 'W1' }, { address: 'W2' }] as any;
  const d: SeedDeps = {
    now: () => clock.t, wallets, amount: 5_000_000n, minStake: () => 1_000_000n, alert: async t => { alerts.push(t); }, balance: async () => 50_000_000n, sol: async () => 10n ** 9n, finished: async () => [],
    position: async (m, w) => held.get(`${m.id}-${w.address}`),
    bet: async (m, w, side, amount) => { bets.push(`${w.address}:${side}`); held.set(`${m.id}-${w.address}`, { side, amount, claimed: false }); return 'tx'; },
    collect: async (m, w, kind) => { got.push(`${m.id}:${w.address}:${kind}`); held.get(`${m.id}-${w.address}`)!.claimed = true; return 'tx'; }, ...over,
  };
  return { s: makeSeeder(d), bets, got, alerts, clock, held };
}

test('each market gets one starter bet per side, once, alternating wallets', async () => {
  const r = seedRig();
  for (let i = 0; i < 3; i++) await r.s.seed(market({ id: 10n }));
  assert.deepEqual(r.bets, ['W1:0', 'W2:1']);
  await r.s.seed(market({ id: 11n })); assert.deepEqual(r.bets.slice(2), ['W1:1', 'W2:0']);
});

test('no starter bet is placed near lock, on a finished market, or when one wallet cannot pay', async () => {
  const late = seedRig(); late.clock.t = LOCK - 59; await late.s.seed(market()); assert.deepEqual(late.bets, []);
  const done = seedRig(); await done.s.seed(market({ state: 1 })); assert.deepEqual(done.bets, []);
  const poor = seedRig({ balance: async w => ((w.address as string) === 'W2' ? 999_999n : 50_000_000n) });
  for (let i = 0; i < 10; i++) { await poor.s.seed(market()); poor.clock.t += 61; }
  assert.deepEqual(poor.bets, []); assert.equal(poor.alerts.length, 1); assert.match(poor.alerts[0], /W2 is low on devnet USDC.*spl-token transfer/);
  const noSol = seedRig({ sol: async w => ((w.address as string) === 'W2' ? 0n : 10n ** 9n) });
  await noSol.s.seed(market()); assert.deepEqual(noSol.bets, []); assert.match(noSol.alerts[0], /W2 is low on devnet SOL/);
});

test('starter stake shrinks to what the poorer wallet holds', async () => {
  const amounts: bigint[] = [];
  const r2 = seedRig({ balance: async w => ((w.address as string) === 'W2' ? 3_400_000n : 17_150_000n), bet: async (m, w, side, amount) => { amounts.push(amount); return 'tx'; } });
  await r2.s.seed(market()); assert.deepEqual(amounts, [3_400_000n, 3_400_000n]);
  assert.equal(starterStake(5_000_000n, [50_000_000n, 50_000_000n], 1_000_000n), 5_000_000n);
});

test('starter stake is rounded down to whole cents', () => {
  assert.equal(starterStake(5_000_000n, [3_456_789n, 9_000_000n], 1_000_000n), 3_450_000n);
});

test('no starter bet when the poorer wallet holds less than the minimum stake', () => {
  assert.equal(starterStake(5_000_000n, [999_999n, 9_000_000n], 1_000_000n), undefined); assert.equal(starterStake(5_000_000n, [1_000_000n, 9_000_000n], 1_000_000n), 1_000_000n);
  assert.equal(starterStake(5_000_000n, [9_999n, 9_000_000n], 1n), undefined); // under a cent
});

test('a low-balance warning goes out under 15 USDC or 0.1 SOL, once per 6 hours', async () => {
  const r = seedRig({ balance: async w => ((w.address as string) === 'W2' ? 20_000_000n : 50_000_000n) });
  await r.s.seed(market({ id: 10n })); assert.equal(r.alerts.length, 0); // exactly 15 left after the bet
  const low = seedRig({ balance: async w => ((w.address as string) === 'W2' ? 19_999_999n : 50_000_000n) });
  await low.s.seed(market({ id: 10n })); assert.equal(low.bets.length, 2); assert.equal(low.alerts.length, 1); assert.match(low.alerts[0], /W2 is running low on devnet USDC/);
  await low.s.seed(market({ id: 11n })); assert.equal(low.alerts.length, 1); // not again within 6 hours
  low.clock.t += 6 * 3_600; await low.s.seed(market({ id: 12n, lockTs: low.clock.t + 3_600 })); assert.equal(low.alerts.length, 2);
  const sol = seedRig({ sol: async w => ((w.address as string) === 'W1' ? 50_000_000n : 10n ** 9n) });
  await sol.s.seed(market()); assert.equal(sol.bets.length, 2); assert.match(sol.alerts[0], /W1 is running low on devnet SOL/);
});

test('a half-placed starter bet is completed on the next try', async () => {
  let fail = true; const r = seedRig();
  const r2 = seedRig({ bet: async (m, w, side) => { if ((w.address as string) === 'W2' && fail) { fail = false; throw new Error('rpc'); } r.bets.push(`${w.address}:${side}`); r2.held.set(`${m.id}-${w.address}`, { side, amount: 5_000_000n, claimed: false }); return 'tx'; } });
  await r2.s.seed(market({ id: 10n })); assert.deepEqual(r.bets, ['W1:0']);
  await r2.s.seed(market({ id: 10n })); assert.deepEqual(r.bets, ['W1:0']);  // waits a minute
  r2.clock.t += 61; await r2.s.seed(market({ id: 10n })); assert.deepEqual(r.bets, ['W1:0', 'W2:1']);
});

test('extra team wallets bet once each, spread across a quick tug entry window, at varied sizes on both sides', async () => {
  const amounts: string[] = [], lock = LOCK, extras = ['X1', 'X2', 'X3', 'X4'].map(address => ({ address })) as any;
  const r = seedRig({ extras, quickAmount: 2_000_000n });
  const bet = r.s; const q = market({ id: 30n, lockTs: lock, endTs: lock + 300 });
  r.clock.t = lock - 120;
  const orig = r.bets.length;
  for (let t = lock - 120; t <= lock; t += 5) { r.clock.t = t; await bet.seed(q); amounts.push(`${t - lock}:${r.bets.length - orig}`); }
  const placed = r.bets.filter(b => b.startsWith('X'));
  assert.equal(r.bets.slice(0, 2).join(), 'W1:0,W2:1'); // the pair goes first, one per side
  assert.equal(placed.length, 4); assert.deepEqual(new Set(placed.map(b => b.split(':')[0])), new Set(['X1', 'X2', 'X3', 'X4']));
  assert.ok(placed.some(b => b.endsWith(':0')) && placed.some(b => b.endsWith(':1')));
  const firstExtra = amounts.find(x => Number(x.split(':')[1]) > 2)!, lastBet = amounts.find(x => Number(x.split(':')[1]) === 6)!;
  assert.ok(Number(firstExtra.split(':')[0]) <= -60, `first extra at ${firstExtra}`); assert.ok(Number(lastBet.split(':')[0]) >= -45 && Number(lastBet.split(':')[0]) <= -15, `last at ${lastBet}`);
  const sizes = [...r.held.entries()].filter(([k]) => k.includes('-X')).map(([, p]) => p.amount);
  assert.ok(new Set(sizes).size >= 3, `sizes ${sizes}`); assert.ok(sizes.every(x => x >= 1_000_000n));
});

test('winnings and refunds are collected once, and losing bets are left alone', async () => {
  const won = market({ id: 20n, state: 1, winner: 1 }), voided = market({ id: 21n, state: 2 }), r = seedRig({ finished: async () => [won, voided] });
  for (const id of ['20', '21']) { r.held.set(`${id}-W1`, { side: 0, amount: 5n, claimed: false }); r.held.set(`${id}-W2`, { side: 1, amount: 5n, claimed: false }); }
  for (let i = 0; i < 4; i++) { await r.s.collect(); r.clock.t += 301; }
  assert.deepEqual(r.got.sort(), ['20:W2:claim', '21:W1:refund', '21:W2:refund']);
});

// ---- budget and secrets

test('a slow transaction is never resent while it can still land', async () => {
  // Fake chain: the transaction confirms after `landsAt` polls, or never; block height passes the limit after `expiresAt` polls.
  const chain = (landsAt: number, expiresAt: number) => {
    let polls = 0;
    return async (method: string) => {
      if (method === 'getSignatureStatuses') return { value: [++polls >= landsAt ? { confirmationStatus: 'confirmed' } : null] };
      if (method === 'getBlockHeight') return polls >= expiresAt ? 101 : 100;
      throw new Error(method);
    };
  };
  const noWait = async () => {};
  assert.equal(await outcome('s', 100, chain(45, 1_000), noWait), 'confirmed'); // after 90 s: the old code would have resent here
  assert.equal(await outcome('s', 100, chain(Infinity, 50), noWait), 'expired');
  assert.equal(await outcome('s', 100, chain(51, 50), noWait), 'confirmed'); // landed just before the height check
  await assert.rejects(outcome('s', 100, chain(Infinity, Infinity), noWait), /not resending/);
  const failed = async (m: string) => (m === 'getSignatureStatuses' ? { value: [{ err: {} }] } : { meta: { logMessages: ['Error Code: EntriesClosed'] } });
  await assert.rejects(outcome('s', 100, failed, noWait), /EntriesClosed/);
});

test('the budget survives restarts and resets each month', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tug-')), 'b.json'); let month = '2026-12';
  const open = () => fileBudget(file, () => month);
  open().spend(94); assert.ok(open().available()); open().spend(1); assert.equal(open().available(), false); assert.equal(open().used(), 95);
  month = '2027-01'; assert.ok(open().available()); assert.equal(open().used(), 0);
});

test('no secret survives redaction, even inside escaped JSON', () => {
  const old = { ...process.env }, key = 'CG-' + 'k'.repeat(24);
  Object.assign(process.env, { COINGECKO_API_KEY: key, RECLAIM_ORG_TOKEN: 'rorg_' + 't'.repeat(30), SOLANA_RPC_URL: 'https://x.helius-rpc.com/?api-key=1234-abcd-5678', DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/secretsecret' });
  try {
    for (const secret of [key, process.env.RECLAIM_ORG_TOKEN!, process.env.SOLANA_RPC_URL!, '1234-abcd-5678', process.env.DISCORD_WEBHOOK_URL!]) {
      const nested = JSON.stringify({ request_json: JSON.stringify({ secretParams: { headers: { 'x-cg-pro-api-key': secret } } }) });
      for (const text of [secret, `error at ${secret}!`, nested]) assert.ok(!redact(text).includes(secret));
    }
    const other = JSON.stringify(JSON.stringify({ 'x-cg-pro-api-key': 'unknown-key-value' }));
    assert.ok(!redact(other).includes('unknown-key-value'), 'a key we were not told about');
  } finally { process.env = old; }
});
