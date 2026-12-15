// The whole market: config, creation, entries, settlement and payouts. One test per rule (design doc §10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from 'ethers';
import { LiteSVM, FailedTransactionMetadata } from 'litesvm';
import { appendTransactionMessageInstructions, createTransactionMessage, generateKeyPairSigner, lamports, pipe, setTransactionMessageFeePayerSigner, signTransactionMessageWithSigners } from '@solana/kit';
import * as t from './lib.mjs';

const T0 = 1_800_000_000, HOUR = 3600, SIX_H = 21600;
const attestor = Wallet.createRandom();
const A = Array.from({ length: 10 }, (_, i) => `coin-a${i}`), B = Array.from({ length: 10 }, (_, i) => `coin-b${i}`);
const IDS = [...A, ...B];
const EVEN = Array(10).fill(1000), PARAMS = '{"url":"test"}';
const flat = n => Array(20).fill(n);
const sides = (a, b) => [...Array(10).fill(a), ...Array(10).fill(b)];
const rejects = async (p, name) => assert.rejects(p, e => { assert.match(e.message, new RegExp(`Error Code: ${name}\\b`)); return true; });

async function world({ init = true, params = {} } = {}) {
  const svm = new LiteSVM();
  svm.addProgramFromFile(t.PROGRAM, new URL('../target/deploy/tug.so', import.meta.url).pathname);
  const signer = async () => { const k = await generateKeyPairSigner(); svm.airdrop(k.address, lamports(100_000_000_000n)); return k; };
  const [admin, keeper, treasury, stranger] = await Promise.all([signer(), signer(), signer(), signer()]);
  const setNow = s => { const c = svm.getClock(); c.unixTimestamp = BigInt(s); svm.setClock(c); };
  setNow(T0);
  const put = (a, data, owner) => svm.setAccount({ address: a, data: new Uint8Array(data), executable: false, lamports: lamports(100_000_000n), programAddress: owner, space: BigInt(data.length) });
  const fresh = async () => (await generateKeyPairSigner()).address;
  const mint = await fresh(), fakeMint = await fresh();
  put(mint, t.mintData(), t.TOKEN); put(fakeMint, t.mintData(), t.TOKEN);
  const token = async (owner, amount = 0, m = mint) => { const a = await fresh(); put(a, t.tokenData(m, owner, amount), t.TOKEN); return a; };

  // make `admin` the upgrade authority
  const programData = await t.programDataPda();
  const pd = svm.getAccount(programData), raw = Buffer.from(pd.data);
  raw[12] = 1; t.pk(admin.address).copy(raw, 13);
  svm.setAccount({ ...pd, data: new Uint8Array(raw) });

  const [config] = await t.configPda();
  const send = async (who, ...ixs) => {
    svm.expireBlockhash();
    const m = pipe(createTransactionMessage({ version: 0 }), m => setTransactionMessageFeePayerSigner(who, m), m => svm.setTransactionMessageLifetimeUsingLatestBlockhash(m), m => appendTransactionMessageInstructions(ixs, m));
    const r = svm.sendTransaction(await signTransactionMessageWithSigners(m));
    if (r instanceof FailedTransactionMetadata) throw new Error(r.err().toString() + '\n' + r.meta().logs().join('\n'));
    return r;
  };
  const p = { ...t.defaultParams, ...params };
  const initIx = who => t.initConfigIx(who, config, mint, programData, { keeper: keeper.address, treasury: treasury.address, attestors: [attestor.address], params: p });
  if (init) await send(admin, initIx(admin));
  const treasuryToken = await token(treasury.address), keeperToken = await token(keeper.address);
  const bal = a => t.tokenAmount(svm.getAccount(a).data);

  const w = { svm, admin, keeper, treasury, stranger, mint, fakeMint, config, params: p, token, signer, send, setNow, initIx, treasuryToken, keeperToken, bal };
  w.user = async (amount = 1_000_000_000) => { const s = await signer(); return { s, token: await token(s.address, amount) }; };
  w.market = async (id, { now = T0, lockTs = now + HOUR, endTs = lockTs + SIX_H, wa = EVEN, wb = EVEN, a = A, b = B, who = keeper, m = mint, labelA = 'AI Agents' } = {}) => {
    const [market] = await t.marketPda(id), vault = await t.vaultPda(market);
    await send(who, t.createMarketIx(who, config, market, vault, m, { id, a: { label: labelA, ids: a, weights: wa }, b: { label: 'Memes', ids: b, weights: wb }, paramsHash: t.paramsHash(PARAMS), lockTs, endTs }));
    const k = { id, market, vault, lockTs, endTs, wa, wb };
    k.read = () => t.readMarket(svm.getAccount(market).data);
    k.pos = u => t.positionPda(market, u.s.address);
    k.enter = async (u, side, amount, over = {}) => send(u.s, t.enterIx(u.s, config, market, over.vault ?? vault, await k.pos(u), over.token ?? u.token, side, amount));
    k.snap = async (kind, prices, at) => {
      const ts = at ?? (kind ? endTs : lockTs) + 100;
      const buffer = await t.bufferPda(market, keeper.address, kind);
      const body = '{' + IDS.map((c, i) => `"${c}":{"usd":${prices[i]}}`).join(',') + '}';
      const claim = await t.sign({ provider: 'http', parameters: PARAMS, context: t.context({ body }), owner: '0x' + '1'.repeat(40), timestampS: ts, epoch: 1 }, attestor);
      const data = t.encodeClaim(claim);
      await send(keeper, t.initBufferIx(keeper, config, market, buffer, kind, data.length));
      for (let o = 0; o < data.length; o += 900) await send(keeper, t.writeBufferIx(keeper, config, buffer, o, data.subarray(o, o + 900)));
      return send(keeper, t.computeIx(), t.submitIx(keeper, config, market, buffer, kind));
    };
    k.open = (prices = flat(1), at) => { setNow((at ?? lockTs + 100) + 20); return k.snap(0, prices, at); };
    k.close = (prices, at) => { setNow((at ?? endTs + 100) + 20); return k.snap(1, prices, at); };
    k.settle = (o = {}) => send(stranger, t.settleIx(config, market, vault, o.treasury ?? treasuryToken, o.open ?? keeperToken, o.close ?? keeperToken));
    k.settleLate = o => { setNow(endTs + 901); return k.settle(o); };
    k.claim = async (u, o = {}) => send(u.s, t.claimIx(u.s, market, vault, o.pos ?? await k.pos(u), o.token ?? u.token));
    k.refund = async u => send(u.s, t.refundIx(u.s, market, vault, await k.pos(u), u.token));
    k.void = () => send(stranger, t.voidIx(config, market));
    k.closeMarket = (who = admin) => send(who, t.closeMarketIx(who, config, market, vault, treasuryToken));
    return k;
  };
  return w;
}

/** Independent model of §4.4: R = sum(w * close/open) - 1, 18 decimals. */
const e18 = x => BigInt(Math.round(x * 1e6)) * 10n ** 12n;
const modelR = (weights, open, close) => weights.reduce((s, w, i) => s + BigInt(w) * (e18(close[i]) * 10n ** 18n / e18(open[i])), 0n) / 10000n - 10n ** 18n;

/** A market with one bettor per side, ready to settle. */
async function ready(w, { open = flat(1), close, stakes = [100_000_000, 50_000_000], id = 1, ...rest } = {}) {
  const m = await w.market(id, rest), u = [await w.user(), await w.user()];
  for (const s of [0, 1]) if (stakes[s]) await m.enter(u[s], s, stakes[s]);
  await m.open(open); await m.close(close);
  return { m, u };
}

// ---- config and access

test('only the upgrade authority can initialize, and only once', async () => {
  const w = await world({ init: false });
  await rejects(w.send(w.stranger, w.initIx(w.stranger)), 'NotUpgradeAuthority');
  await w.send(w.admin, w.initIx(w.admin));
  await assert.rejects(w.send(w.admin, w.initIx(w.admin)), /already in use/);
});

test('every admin instruction rejects a stranger and the keeper', async () => {
  const w = await world(), c = w.config;
  for (const who of [w.stranger, w.keeper])
    for (const ix of [t.setAttestorsIx(who, c, [attestor.address]), t.setParamsIx(who, c, w.params), t.setKeeperIx(who, c, who.address), t.pauseIx(who, c), t.unpauseIx(who, c)])
      await rejects(w.send(who, ix), 'NotAdmin');
  const { m } = await ready(w, { close: sides(2, 1) });
  await m.settleLate();
  await rejects(m.closeMarket(w.stranger), 'NotAdmin');
});

test('only the keeper can create markets, and set_keeper moves that right', async () => {
  const w = await world();
  await rejects(w.market(1, { who: w.stranger }), 'NotKeeper');
  await rejects(w.market(1, { who: w.admin }), 'NotKeeper');
  await w.send(w.admin, t.setKeeperIx(w.admin, w.config, w.stranger.address));
  await rejects(w.market(1), 'NotKeeper');
  await w.market(1, { who: w.stranger });
});

test('config values must be in range', async () => {
  const w = await world(), bad = p => rejects(w.send(w.admin, t.setParamsIx(w.admin, w.config, { ...w.params, ...p })), 'BadConfig');
  await bad({ feeBps: 501 }); await bad({ tolerance: 0 }); await bad({ tolerance: 1801 }); await bad({ grace: 900 }); await bad({ grace: 86401 }); await bad({ min: 0 }); await bad({ min: 10, max: 9 });
  for (const l of [[], Array(9).fill(attestor.address), ['0x' + '0'.repeat(40)]]) await rejects(w.send(w.admin, t.setAttestorsIx(w.admin, w.config, l)), 'BadConfig');
});

test('a removed attestor can no longer sign snapshots', async () => {
  const w = await world(), m = await w.market(1);
  await w.send(w.admin, t.setAttestorsIx(w.admin, w.config, [Wallet.createRandom().address]));
  await rejects(m.open(), 'UnknownAttestor');
});

// ---- creating markets

test('a market needs two valid baskets', async () => {
  const w = await world(), bad = o => rejects(w.market(1, o), 'BadBasket');
  await bad({ a: A.slice(0, 9) }); await bad({ a: [...A, 'x'] }); await bad({ wa: EVEN.slice(0, 9) });
  await bad({ wa: [...EVEN.slice(0, 9), 999] });
  await bad({ wa: [2501, 499, ...EVEN.slice(0, 7), 0] }); await bad({ wa: [2501, ...Array(8).fill(833), 835] }); await bad({ wa: [0, 2000, ...EVEN.slice(0, 8)] });
  await bad({ b: [A[0], ...B.slice(1)] }); await bad({ a: [A[1], ...A.slice(1)] });
  for (const id of ['', 'Upper', 'sp ace', 'quo"te', 'x'.repeat(41)]) await bad({ a: [id, ...A.slice(1)] });
  await bad({ labelA: '' }); await bad({ labelA: 'x'.repeat(25) });
  await w.market(1, { wa: [2500, 2500, 2500, 1800, ...Array(6).fill(0).map((_, i) => i < 5 ? 100 : 200)] });
});

test('a market must lock in the future and run 6 hours, or 1 hour when allowed', async () => {
  const w = await world(), bad = o => rejects(w.market(1, o), 'BadSchedule');
  await bad({ lockTs: T0 }); await bad({ lockTs: T0 - 1 });
  for (const len of [0, -1, SIX_H - 1, SIX_H + 1, 86400]) await bad({ endTs: T0 + HOUR + len });
  await w.market(1, { endTs: T0 + HOUR + HOUR });
  await w.send(w.admin, t.setParamsIx(w.admin, w.config, { ...w.params, short: false }));
  await rejects(w.market(2, { endTs: T0 + HOUR + HOUR }), 'BadSchedule');
  await w.market(2);
});

test('the same market id cannot be created twice', async () => {
  const w = await world();
  await w.market(1);
  await assert.rejects(w.market(1), /already in use/);
});

test('a market cannot use a token other than USDC', async () => {
  const w = await world();
  await rejects(w.market(1, { m: w.fakeMint }), 'ConstraintHasOne');
});

// ---- entering

test('entries close exactly at lock', async () => {
  const w = await world(), m = await w.market(1), u = await w.user();
  w.setNow(m.lockTs - 1); await m.enter(u, 0, 100);
  w.setNow(m.lockTs); await rejects(m.enter(u, 0, 100), 'EntriesClosed');
  w.setNow(m.lockTs + 1); await rejects(m.enter(u, 0, 100), 'EntriesClosed');
});

test('entering moves the stake into the vault, adds up, and stays on one side', async () => {
  const w = await world(), m = await w.market(1), u = await w.user(1000);
  await m.enter(u, 1, 300); await m.enter(u, 1, 200);
  assert.equal(w.bal(u.token), 500n); assert.equal(w.bal(m.vault), 500n);
  const r = m.read(); assert.deepEqual([r.poolA, r.poolB, r.positionsA, r.positionsB], [0n, 500n, 0, 1]);
  await rejects(m.enter(u, 0, 100), 'WrongSide');
  await rejects(m.enter(u, 2, 100), 'BadSide');
});

test('stakes respect the minimum and the per-position maximum', async () => {
  const w = await world({ params: { min: 100, max: 1000 } }), m = await w.market(1), u = await w.user();
  await rejects(m.enter(u, 0, 99), 'BadStake'); await rejects(m.enter(u, 0, 1001), 'BadStake');
  await m.enter(u, 0, 900); await rejects(m.enter(u, 0, 101), 'BadStake'); await m.enter(u, 0, 100);
});

test("fake USDC, someone else's tokens or another market's vault are rejected", async () => {
  const w = await world(), m = await w.market(1), other = await w.market(2), u = await w.user(), v = await w.user();
  await rejects(m.enter(u, 0, 100, { token: await w.token(u.s.address, 1000, w.fakeMint) }), 'ConstraintTokenMint');
  await rejects(m.enter(u, 0, 100, { token: v.token }), 'ConstraintTokenOwner');
  await rejects(m.enter(u, 0, 100, { vault: other.vault }), 'ConstraintSeeds');
});

// ---- snapshots and returns (D6)

test('a close snapshot before any open snapshot is rejected', async () => {
  const w = await world(), m = await w.market(1);
  await rejects(m.close(flat(1)), 'NoOpenSnapshot');
  assert.equal(m.read().closeTs, 0);
});

test('a close snapshot stores both returns, matching an independent model', async () => {
  const w = await world();
  const wa = [2500, 1500, 1000, 1000, 1000, 800, 700, 600, 500, 400], wb = [...wa].reverse();
  const open = IDS.map((_, i) => 0.0123 * (i + 1) ** 3), close = IDS.map((_, i) => +(0.0123 * (i + 1) ** 3 * (0.7 + i * 0.041)).toFixed(6));
  const o = open.map(x => +x.toFixed(6));
  const m = await w.market(1, { wa, wb });
  await m.open(o); const r = await m.close(close);
  const x = m.read();
  assert.equal(x.rA, modelR(wa, o.slice(0, 10), close.slice(0, 10)));
  assert.equal(x.rB, modelR(wb, o.slice(10), close.slice(10)));
  assert.ok(r.computeUnitsConsumed() < 1_400_000n);
  console.log('close snapshot compute units:', r.computeUnitsConsumed().toString());
});

test('an earlier close snapshot replaces the first and recomputes the returns', async () => {
  const w = await world(), m = await w.market(1);
  await m.open(flat(2));
  await m.close(sides(4, 2), m.endTs + 200);
  assert.deepEqual([m.read().rA, m.read().rB], [10n ** 18n, 0n]);
  w.setNow(m.endTs + 300);
  await m.snap(1, sides(1, 3), m.endTs + 150);
  assert.deepEqual([m.read().rA, m.read().rB, m.read().closeTs], [-(5n * 10n ** 17n), 5n * 10n ** 17n, m.endTs + 150]);
  await rejects(m.snap(1, sides(9, 9), m.endTs + 150), 'NotEarlier');
  assert.equal(m.read().rB, 5n * 10n ** 17n);
});

test('open prices stay until settle, which zeroes them', async () => {
  const w = await world(), { m } = await ready(w, { close: sides(2, 1) });
  assert.deepEqual(m.read().prices, Array(20).fill(10n ** 18n));
  await m.settleLate();
  assert.deepEqual(m.read().prices, Array(20).fill(0n));
});

test('open prices are zeroed when a market voids too', async () => {
  const w = await world();
  const tie = await ready(w, { close: flat(2) }); await tie.m.settleLate();
  assert.equal(tie.m.read().state, 2); assert.deepEqual(tie.m.read().prices, Array(20).fill(0n));
  const base = tie.m.endTs + 10_000; w.setNow(base);
  const m = await w.market(2, { now: base }); await m.open(); w.setNow(m.endTs + 7201); await m.void();
  assert.deepEqual(m.read().prices, Array(20).fill(0n));
});

// ---- settling

test('the better basket wins and the pot is split exactly', async () => {
  for (const [close, winner] of [[sides(1.2, 1.1), 0], [sides(0.8, 0.9), 1]]) {
    const w = await world(), { m, u } = await ready(w, { close });
    await m.settleLate();
    const r = m.read(); assert.deepEqual([r.state, r.winner, r.fee], [1, winner, 3_000_000n]); // 2% of 150 USDC
    assert.equal(w.bal(w.keeperToken), 500_000n); assert.equal(w.bal(w.treasuryToken), 2_500_000n);
    const before = w.bal(u[winner].token); await m.claim(u[winner]);
    assert.equal(w.bal(u[winner].token) - before, 147_000_000n);
    assert.equal(w.bal(m.vault), 0n);
    await rejects(m.claim(u[1 - winner]), 'NotWinner');
  }
});

test('rewards never exceed the fee', async () => {
  for (const [params, keeper, treasury] of [[{ feeBps: 0 }, 0n, 0n], [{ reward: 2_000_000 }, 3_000_000n, 0n]]) {
    const w = await world({ params }), { m, u } = await ready(w, { close: sides(2, 1) });
    await m.settleLate();
    assert.equal(w.bal(w.keeperToken), keeper); assert.equal(w.bal(w.treasuryToken), treasury);
    await m.claim(u[0]);
  }
});

test('settle only works after the window, with both snapshots, once', async () => {
  const w = await world(), m = await w.market(1), u = [await w.user(), await w.user()];
  await m.enter(u[0], 0, 100); await m.enter(u[1], 1, 100);
  await rejects(m.claim(u[0]), 'BadState'); await rejects(m.refund(u[0]), 'BadState');
  w.setNow(m.endTs + 901); await rejects(m.settle(), 'MissingSnapshot');
  await m.open(); w.setNow(m.endTs + 901); await rejects(m.settle(), 'MissingSnapshot');
  await m.close(sides(2, 1));
  w.setNow(m.endTs + 900); await rejects(m.settle(), 'TooEarly');
  w.setNow(m.endTs + 901); await m.settle();
  await rejects(m.settle(), 'AlreadySettled'); await rejects(m.void(), 'AlreadySettled');
  await rejects(m.refund(u[0]), 'BadState');
});

test('no snapshot is accepted after a market settles', async () => {
  const w = await world(), { m } = await ready(w, { close: sides(2, 1) });
  await m.settleLate();
  w.setNow(m.endTs + 120);
  await rejects(m.snap(1, sides(1, 2), m.endTs + 50), 'BadState');
});

test('settle only pays the treasury and the real submitters', async () => {
  const w = await world(), { m } = await ready(w, { close: sides(2, 1) }), thief = await w.token(w.stranger.address);
  for (const o of [{ treasury: thief }, { open: thief }, { close: thief }]) await rejects(m.settleLate(o), 'ConstraintTokenOwner');
});

// ---- voids and refunds

test('a market with one empty side voids and refunds in full', async () => {
  for (const stakes of [[100, 0], [0, 100]]) {
    const w = await world(), { m, u } = await ready(w, { close: sides(2, 1), stakes }), who = u[stakes[0] ? 0 : 1];
    await m.settleLate(); assert.equal(m.read().state, 2);
    await m.refund(who); assert.equal(w.bal(who.token), 1_000_000_000n); assert.equal(w.bal(w.treasuryToken), 0n);
  }
});

test('a gap under 1 basis point is a tie; exactly 1 is not', async () => {
  for (const [a, state] of [[1.000099, 2], [1.0001, 1]]) {
    const w = await world(), { m, u } = await ready(w, { close: sides(a, 1) });
    await m.settleLate(); assert.equal(m.read().state, state);
    if (state === 2) { await rejects(m.claim(u[0]), 'BadState'); await m.refund(u[0]); await m.refund(u[1]); assert.equal(w.bal(m.vault), 0n); }
  }
});

test('a missing snapshot voids only after the grace period', async () => {
  const w = await world(), m = await w.market(1), u = await w.user();
  await m.enter(u, 0, 100);
  w.setNow(m.lockTs + 7200); await rejects(m.void(), 'TooEarly');
  w.setNow(m.lockTs + 7201); await m.void(); await m.refund(u); assert.equal(w.bal(u.token), 1_000_000_000n);
  const now = m.lockTs + 8000, k = await w.market(2, { now });
  await k.open(); w.setNow(k.endTs + 7200); await rejects(k.void(), 'TooEarly');
  w.setNow(k.endTs + 7201); await k.void();
});

// ---- quick tugs (design doc §4.5)

const QUICK = 300;

test('a quick market (5 minutes) is accepted only while allow_short', async () => {
  const w = await world();
  await w.market(1, { endTs: T0 + HOUR + QUICK });
  for (const len of [QUICK - 1, QUICK + 1]) await rejects(w.market(2, { endTs: T0 + HOUR + len }), 'BadSchedule');
  await w.send(w.admin, t.setParamsIx(w.admin, w.config, { ...w.params, short: false }));
  await rejects(w.market(3, { endTs: T0 + HOUR + QUICK }), 'BadSchedule');
});

test('a quick market takes proofs only within 240 s of each boundary', async () => {
  // A rejected submit leaves its buffer behind, so each rejection uses a fresh market.
  const w = await world(), q = id => w.market(id, { endTs: T0 + HOUR + QUICK });
  const [late, slow, closeLate, m] = [await q(1), await q(2), await q(3), await q(4)], u = [await w.user(), await w.user()];
  await m.enter(u[0], 0, 100); await m.enter(u[1], 1, 100);
  w.setNow(late.lockTs + 239); await rejects(late.snap(0, flat(1), late.lockTs + 241), 'OutsideWindow');
  w.setNow(slow.lockTs + 241); await rejects(slow.snap(0, flat(1), slow.lockTs + 100), 'SubmissionOutsideWindow');
  w.setNow(closeLate.lockTs + 240); await closeLate.snap(0, flat(1), closeLate.lockTs + 240);
  w.setNow(closeLate.endTs + 239); await rejects(closeLate.snap(1, sides(2, 1), closeLate.endTs + 241), 'OutsideWindow');

  w.setNow(m.lockTs + 240); await m.snap(0, flat(1), m.lockTs + 240);
  w.setNow(m.endTs + 60); await m.snap(1, sides(2, 1), m.endTs + 30);
  w.setNow(m.endTs + 240); await rejects(m.settle(), 'TooEarly');
  w.setNow(m.endTs + 241); await m.settle(); assert.equal(m.read().state, 1);
});

test('a quick market with a missing snapshot voids after 900 s', async () => {
  const w = await world(), m = await w.market(1, { endTs: T0 + HOUR + QUICK }), u = await w.user();
  await m.enter(u, 0, 100);
  w.setNow(m.lockTs + 900); await rejects(m.void(), 'TooEarly');
  w.setNow(m.lockTs + 901); await m.void(); await m.refund(u); assert.equal(w.bal(u.token), 1_000_000_000n);
});

test('a market with both snapshots can never be voided as stale', async () => {
  const w = await world(), { m } = await ready(w, { close: sides(2, 1) });
  w.setNow(m.endTs + 999_999); await rejects(m.void(), 'TooEarly'); await m.settle();
});

// ---- payouts

test('nobody is paid twice, and nobody can claim for someone else', async () => {
  const w = await world(), { m, u } = await ready(w, { close: sides(2, 1) });
  await m.settleLate();
  await rejects(m.claim(u[1], { pos: await m.pos(u[0]) }), 'ConstraintSeeds');
  await rejects(m.claim(u[0], { token: u[1].token }), 'ConstraintTokenOwner');
  await m.claim(u[0]); await rejects(m.claim(u[0]), 'AlreadyClaimed');
  const w2 = await world(), tie = await ready(w2, { close: flat(1) });
  await tie.m.settleLate(); await tie.m.refund(tie.u[0]); await rejects(tie.m.refund(tie.u[0]), 'AlreadyClaimed');
});

test('a pause blocks new markets and entries, but never payouts', async () => {
  const w = await world(), { m, u } = await ready(w, { close: sides(2, 1) });
  const now = m.endTs + 901; w.setNow(now); const m2 = await w.market(2, { now });
  await w.send(w.admin, t.pauseIx(w.admin, w.config));
  await rejects(w.market(3, { now }), 'Paused'); await rejects(m2.enter(u[0], 0, 100), 'Paused');
  await m.settle(); await m.claim(u[0]);
  await w.send(w.admin, t.unpauseIx(w.admin, w.config)); await m2.enter(u[0], 0, 100);
});

test('a market closes only once everyone is paid, or after 30 days', async () => {
  const w = await world(), { m, u } = await ready(w, { close: sides(2, 1) });
  await rejects(m.closeMarket(), 'BadState');
  await m.settleLate(); await rejects(m.closeMarket(), 'TooEarly');
  await m.claim(u[0]); await m.closeMarket();
  assert.equal(w.svm.getAccount(m.vault).exists, false); assert.equal(m.read().state, 3);
  await rejects(m.closeMarket(), 'AccountNotInitialized');

  const w2 = await world(), r = await ready(w2, { close: sides(2, 1) });
  await r.m.settleLate(); w2.setNow(r.m.endTs + 30 * 86400); await rejects(r.m.closeMarket(), 'TooEarly');
  w2.setNow(r.m.endTs + 30 * 86400 + 1); await r.m.closeMarket();
  assert.equal(w2.bal(w2.treasuryToken), 2_500_000n + 147_000_000n);
});

test('a closed market id can never be reused, so old positions stay dead', async () => {
  const w = await world(), { m, u } = await ready(w, { close: sides(2, 1) });
  await m.settleLate(); await m.claim(u[0]); await m.closeMarket();
  await assert.rejects(w.market(1, { now: m.endTs + 2000 }), /already in use/);
});

test('funds are conserved across 200 random markets', { timeout: 300_000 }, async () => {
  let seed = 20261211; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const w = await world({ params: { reward: 250_000 } });
  const users = await Promise.all(Array.from({ length: 6 }, () => w.user(1e15)));
  let now = T0; const seen = { settled: 0, voided: 0, dust: 0 };
  for (let id = 1; id <= 200; id++) {
    const m = await w.market(id, { now }), bets = [];
    for (const u of users) if (rnd() < 0.7) {
      const amount = Math.floor(10 ** (rnd() * 11)) + 1, side = rnd() < 0.5 ? 0 : 1;
      await m.enter(u, side, amount); bets.push({ u, side, amount: BigInt(amount) });
    }
    const total = bets.reduce((s, b) => s + b.amount, 0n);
    assert.equal(w.bal(m.vault), total);
    const price = () => +(0.0001 + rnd() * 100).toFixed(6);
    const open = IDS.map(price), close = rnd() < 0.1 ? open : open.map(p => +(p * (0.5 + rnd())).toFixed(6) || 0.000001);
    await m.open(open); await m.close(close);
    const fees0 = w.bal(w.treasuryToken) + w.bal(w.keeperToken);
    await m.settleLate();
    const fees = w.bal(w.treasuryToken) + w.bal(w.keeperToken) - fees0, r = m.read();
    let paid = 0n;
    if (r.state === 1) {
      seen.settled++;
      const rA = modelR(EVEN, open.slice(0, 10), close.slice(0, 10)), rB = modelR(EVEN, open.slice(10), close.slice(10));
      assert.equal(r.winner, rA > rB ? 0 : 1);
      assert.equal(fees, total * 200n / 10000n);
    } else { seen.voided++; assert.equal(r.state, 2); assert.equal(fees, 0n); }
    for (const b of bets) {
      const before = w.bal(b.u.token);
      if (r.state === 2) await m.refund(b.u);
      else if (b.side === r.winner) await m.claim(b.u);
      else continue;
      const got = w.bal(b.u.token) - before; paid += got;
      if (r.state === 2) assert.equal(got, b.amount);
    }
    const dust = w.bal(m.vault);
    assert.equal(total, paid + fees + dust, `market ${id}`);
    assert.ok(dust >= 0n && dust < BigInt(bets.length + 1), `dust ${dust}`);
    if (dust > 0n) seen.dust++;
    assert.equal(m.read().claimsLeft, 0);
    await m.closeMarket();
    now = m.endTs + 2000; w.setNow(now);
  }
  console.log('200 markets:', JSON.stringify(seen));
  assert.ok(seen.settled > 50 && seen.voided > 5 && seen.dust > 5);
});
