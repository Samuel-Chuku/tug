import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Keypair, PublicKey } from '@solana/web3.js';
// @ts-ignore: the on-chain tests' own encoders, so the two check each other
import * as onchain from '../../tests/lib.mjs';
import bs58, { toKey } from '../lib/base58.ts';
import * as tug from '../lib/tug.ts';
import { arrange, betStatus, rope, ROPE_FULL, collectable, previewPayout, result, when, countdown, liveReturn, myBets, parseUsdc, payoutPerUsdc, percent, phase, returns, stakeProblem } from '../lib/market.ts';

const IDS: string[] = onchain.SAMPLE_IDS, E18 = '000000000000000000';
const side = (ids: string[]): tug.Side => ({ label: 'x', ids, weights: Array(10).fill(1000) });
const market = (o: Partial<tug.Market> = {}): tug.Market => ({
  id: '1', address: PublicKey.default.toBase58(), state: 0, lockTs: 1000, endTs: 22600, a: side(IDS.slice(0, 10)), b: side(IDS.slice(10)), paramsHash: '', openTs: 0, openPrices: Array(20).fill('0'), openSubmitter: '',
  closeTs: 0, closeSubmitter: '', poolA: '5000000', poolB: '5000000', feePaid: '0', winner: 255, rA: '0', rB: '0', betsA: 1, betsB: 1, ...o,
});
const pos = (o: Partial<tug.Position> = {}): tug.Position => ({ marketId: '1', side: 0, amount: '5000000', claimed: false, ...o });
const config: tug.Config = { feeBps: 200, minStake: '1000000', maxStake: '10000000', toleranceS: 900, paused: false, attestors: [] };

test('discriminators are right', () => {
  for (const [name, b] of Object.entries(tug.DISC)) assert.deepEqual(b, [...createHash('sha256').update(name).digest().subarray(0, 8)], name);
});

test('addresses and instructions match the on-chain tests', async () => {
  const me = Keypair.generate().publicKey, s = { address: me.toBase58() } as any, [config] = await onchain.configPda(), [m] = await onchain.marketPda(7);
  const vault = await onchain.vaultPda(m), p = await onchain.positionPda(m, s.address), ata = tug.ataPda(me).toBase58(), key = new PublicKey(m);
  assert.equal(tug.marketPda(7n).toBase58(), m); assert.equal(tug.bufferPda(key, me, 1).toBase58(), await onchain.bufferPda(m, s.address, 1));
  const same = (mine: any, theirs: any) => {
    assert.deepEqual([...mine.data], [...theirs.data]);
    // AccountRole: bit 0 is writable, bit 1 is signer
    assert.deepEqual(mine.keys.map((k: any) => [k.pubkey.toBase58(), k.isWritable, k.isSigner]), theirs.accounts.map((a: any) => [a.address, !!(a.role & 1), !!(a.role & 2)]));
  };
  same(tug.enterIx(me, key, 1, 12_345n), onchain.enterIx(s, config, m, vault, p, ata, 1, 12_345));
  same(tug.claimIx(me, key), onchain.claimIx(s, m, vault, p, ata));
  same(tug.refundIx(me, key), onchain.refundIx(s, m, vault, p, ata));
});

test('accounts and events decode', () => {
  const k = Keypair.generate().publicKey.toBase58(), m = tug.decodeMarket(k, onchain.marketData({ id: 9, lockTs: 100, endTs: 200, ids: IDS, paramsHash: '0x' + 'ab'.repeat(32), bump: 1 }));
  assert.deepEqual([m.id, m.state, m.lockTs, m.endTs, m.openTs, m.closeTs, m.poolA, m.rA], ['9', 0, 100, 200, 0, 0, '0', '0']); assert.deepEqual([...m.a.ids, ...m.b.ids], IDS);
  const c = tug.decodeConfig(onchain.configData({ keeper: k, attestors: [onchain.SAMPLE_ATTESTOR], bump: 3 }));
  assert.deepEqual(c, { feeBps: 200, minStake: '1', maxStake: '1000000000', toleranceS: 900, paused: false, attestors: [onchain.SAMPLE_ATTESTOR] });
  assert.equal(m.paramsHash, 'ab'.repeat(32));
  assert.throws(() => tug.decodeMarket(k, new Uint8Array(1800)), /not a market/); assert.throws(() => tug.decodeMarket(k, Uint8Array.from(tug.DISC['account:Market'])), /too short/);
  const ts = Buffer.alloc(8); ts.writeBigInt64LE(77n);
  const ev = Buffer.concat([Buffer.from(tug.DISC['event:SnapshotAccepted']), new PublicKey(k).toBuffer(), Buffer.from([1]), ts, Buffer.alloc(20, 0xab), Buffer.alloc(32)]);
  const logs = ['Program log: hi', 'Program data: ' + ev.toString('base64')];
  assert.deepEqual(tug.snapshotEvent(logs, k, 1), { ts: 77, attestor: '0x' + 'ab'.repeat(20) }); assert.equal(tug.snapshotEvent(logs, k, 0), undefined);
});

test('a market moves through its phases', () => {
  const at = (o: Partial<tug.Market>, now: number) => phase(market(o), now, 900), opened = { openTs: 1090 };
  for (const [o, now, want] of [[{}, 999, 'open'], [{ poolB: '0' }, 999, 'open'], [{ poolB: '0' }, 1000, 'refunding'], [{}, 1000, 'locked'], [opened, 1100, 'live'], [opened, 22599, 'live'], [opened, 22600, 'ended'], [{ ...opened, closeTs: 22690 }, 23500, 'ended'], [{ ...opened, closeTs: 22690 }, 23501, 'settling'],
    [{ state: 1, winner: 0 }, 1, 'settled'], [{ state: 2 }, 1, 'voided'], [{ state: 3, winner: 1 }, 1, 'settled'], [{ state: 3 }, 1, 'voided']] as const) assert.equal(at(o as any, now), want);
});

test('returns use recorded results once final, and estimates before', () => {
  const prices = Object.fromEntries(IDS.map((id, i) => [id, i < 10 ? 2.2 : 1.8])), openPrices = Array(20).fill('2' + E18);
  const r = returns(market({ openTs: 1, openPrices }), prices);
  assert.ok(Math.abs(r.a! - 0.1) < 1e-9 && Math.abs(r.b! + 0.1) < 1e-9 && !r.final);
  assert.deepEqual(returns(market({ openTs: 1, closeTs: 2, rA: '50000000000000000', rB: '-20000000000000000' }), {}), { a: 0.05, b: -0.02, final: true });
  assert.deepEqual(returns(market(), prices), { final: false });
  assert.equal(liveReturn(side(IDS.slice(0, 10)), openPrices, { ...prices, [IDS[3]]: undefined }), undefined);
});

test('payouts match the program', () => {
  assert.equal(payoutPerUsdc(market(), 0, 200), 1.96); assert.equal(payoutPerUsdc(market({ poolB: '0' }), 0, 200), undefined);
  const won = market({ state: 1, winner: 0, poolA: '100000000', poolB: '50000000', feePaid: '3000000' });
  assert.deepEqual(collectable(won, pos({ amount: '100000000' })), { kind: 'claim', amount: 147_000_000n });
  assert.deepEqual(collectable(won, pos({ amount: '33333333' })), { kind: 'claim', amount: 48_999_999n }); // rounds down
  assert.equal(collectable(won, pos({ side: 1 })), undefined); assert.equal(collectable(won, pos({ claimed: true })), undefined); assert.equal(collectable(market(), pos()), undefined);
  assert.deepEqual(collectable(market({ state: 2 }), pos({ side: 1 })), { kind: 'refund', amount: 5_000_000n });
});

test('amounts are read strictly', () => {
  for (const [s, v] of [['5', 5_000_000n], ['2.50', 2_500_000n], ['0.000001', 1n], [' 7. ', 7_000_000n]] as const) assert.equal(parseUsdc(s), v);
  for (const s of ['', '-1', '1e3', '1,000', '.5', '0.0000001', 'abc', '1.2.3', '1234567890']) assert.equal(parseUsdc(s), undefined, s);
  assert.equal(stakeProblem('5', config, 5_000_000n, 0n), undefined);
  assert.match(stakeProblem('0.99', config, undefined, 0n)!, /smallest/); assert.match(stakeProblem('6', config, 99_000_000n, 5_000_000n)!, /most/); assert.match(stakeProblem('6', config, 5_000_000n, 0n)!, /You have 5\.00/); assert.match(stakeProblem('x', config, 0n, 0n)!, /Enter an amount/);
});

test('the home page picks the right markets', () => {
  const ms = [market({ id: 'next', lockTs: 5000 }), market({ id: 'live', lockTs: 1000 }), market({ id: 'old', lockTs: 500, state: 1 }), market({ id: 'older', lockTs: 100, state: 2 })], r = arrange(ms, 2000);
  assert.deepEqual([r.open?.id, r.live?.id, r.past.map(m => m.id)], ['next', 'live', ['old', 'older']]);
});

test('each bet says where it stands', () => {
  const st = (m: Partial<tug.Market>, p: Partial<tug.Position> = {}, now = 400) => betStatus(market(m), pos(p), now, config), won = { state: 1, winner: 0, feePaid: '200000' } as const;
  assert.equal(st({}), 'Open for bets. Betting closes in 10m 00s. Pays 9.80 USDC if it wins, at current pools');
  assert.equal(st({ poolA: '5000000', poolB: '10000000' }, { side: 1 }, 1050), 'Bets closed. Waiting for the starting prices. Pays 7.35 USDC if it wins');
  assert.match(st({ openTs: 1090 }, {}, 22000), /^Live\. Ends in 10m 00s\. Pays 9\.80/);
  assert.equal(st({ poolB: '0' }), 'Open for bets. Betting closes in 10m 00s'); assert.match(st({ poolB: '0' }, {}, 1001), /refund/);
  assert.equal(st(won), 'Won 9.80 USDC. Ready to collect'); assert.equal(st(won, { claimed: true }), 'Won 9.80 USDC. Collected'); assert.equal(st(won, { side: 1 }), 'Lost');
  assert.equal(st({ ...won, state: 3 }, { claimed: true }), 'Won 9.80 USDC. Collected');
  assert.equal(st({ state: 2 }), 'Refund of 5.00 USDC ready'); assert.equal(st({ state: 2 }, { claimed: true }), 'Refunded');
});

test('your bets lists what to collect first', () => {
  const ms = [market({ id: 'running', lockTs: 900 }), market({ id: 'lost', lockTs: 800, state: 1, winner: 1 }), market({ id: 'not mine', lockTs: 700 }), market({ id: 'refund', lockTs: 100, state: 2 })];
  const r = myBets(ms, ['lost', 'running', 'refund'].map(marketId => pos({ marketId })));
  assert.deepEqual(r.map(x => [x.m.id, x.due]), [['refund', true], ['running', false], ['lost', false]]);
});

test('the bet form previews what a win pays', () => {
  assert.equal(previewPayout(market({ poolA: '5000000', poolB: '10000000' }), 1, 0n, 5_000_000n, 200), 6_533_333n); // 5 of 15 on side B, 20 total less 2%
  assert.equal(previewPayout(market({ poolA: '5000000', poolB: '10000000' }), 1, 5_000_000n, 0n, 200), 7_350_000n); // same as claiming now
  assert.equal(previewPayout(market({ poolB: '0' }), 0, 0n, 1_000_000n, 200), undefined);
  assert.equal(previewPayout(market({ poolA: '0', poolB: '0' }), 1, 0n, 2_000_000n, 200), undefined);
});

test('past markets say how they came out', () => {
  assert.equal(result(market({ state: 1, winner: 1, rA: '-13382000543818572', rB: '-9838322265176800' }), 0, 900), 'x won, −0.98% vs −1.34%');
  assert.equal(result(market({ state: 2 }), 0, 900), 'Voided. Everyone was refunded'); assert.equal(result(market({ state: 3 }), 0, 900), 'Voided. Everyone was refunded');
  assert.equal(result(market({ openTs: 1090 }), 1100, 900), 'Live'); assert.equal(when(1797001295), '11 Dec, 15:01 UTC');
});

test('the rope follows the return gap, full at 2%, with a tie zone', () => {
  const live = (ra: number, rb: number) => {
    const openPrices = Array(20).fill('1' + E18), prices = Object.fromEntries(IDS.map((id, i) => [id, i < 10 ? 1 + ra : 1 + rb]));
    return rope(market({ openTs: 1090, openPrices }), 5000, 900, prices);
  };
  const r = live(0.01, 0); assert.ok(Math.abs(r.pull + 0.5) < 1e-9 && r.ahead === 0 && r.estimate && !r.tie); // A ahead by 1%: halfway to A
  assert.equal(live(-0.03, 0).pull, 1); assert.equal(live(0.05, -0.05).pull, -1); // beyond 2% stays at the edge
  const t = live(0.00005, 0); assert.ok(t.tie && t.ahead === undefined); assert.match(t.text, /Dead even/);
  assert.match(live(0, 0.0123).text, /^x ahead by 1\.23 points \(estimate/); assert.equal(ROPE_FULL, 0.02);
});

test('the rope has a state for every phase', () => {
  const at = (o: Partial<tug.Market>, now: number) => rope(market(o), now, 900, {});
  assert.deepEqual([at({}, 999).pull, at({}, 999).slack], [0, false]); assert.match(at({}, 999).text, /Even until betting closes/);
  assert.match(at({}, 1000).text, /being proven/);
  assert.ok(at({ state: 2 }, 1).slack); assert.ok(at({ poolB: '0' }, 1001).slack);
  const won = at({ state: 1, winner: 1, openTs: 1, closeTs: 2, rA: '-7231000000000000', rB: '2904000000000000' }, 1);
  assert.deepEqual([won.pull, won.ahead, won.estimate], [1, 1, false]); // snaps to the winner, from proven returns
  const final = at({ openTs: 1090, closeTs: 22690, rA: '10000000000000000', rB: '0' }, 22700);
  assert.deepEqual([final.pull, final.estimate], [-0.5, false]); assert.match(final.text, /settling soon/);
  assert.match(at({ openTs: 1090 }, 5000).text, /Waiting for prices/);
});

test('small helpers', () => {
  assert.deepEqual([countdown(59), countdown(3599), countdown(3600), countdown(-5)], ['0m 59s', '59m 59s', '1h 00m', '0m 00s']); assert.deepEqual([percent(0.01234), percent(-0.5)], ['+1.23%', '−50.00%']);
  const k = Keypair.generate().publicKey; assert.equal(bs58(k.toBytes()), k.toBase58()); assert.equal(bs58(new Uint8Array([0, 0, 1])), '112');
  assert.equal(toKey('nope!'), undefined); assert.equal(toKey(null), undefined); assert.ok(toKey(k.toBase58())!.equals(k));
});

test('bets are read from enter calls on this market only', async () => {
  const { entersIn } = await import('../lib/bets.ts');
  const me = Keypair.generate().publicKey, m = tug.marketPda(7n), other = tug.marketPda(8n);
  const raw = (ix: any) => ({ program: ix.programId.toBase58(), accounts: ix.keys.map((k: any) => k.pubkey.toBase58()), data: new Uint8Array(ix.data) });
  assert.deepEqual(entersIn([raw(tug.enterIx(me, m, 1, 12_345n))], m.toBase58()), [{ owner: me.toBase58(), side: 1, amount: 12_345n }]);
  assert.deepEqual(entersIn([raw(tug.enterIx(me, other, 0, 5n)), raw(tug.claimIx(me, m)), raw(tug.createAtaIx(me))], m.toBase58()), []);
});

test('proof rows list every accepted proof newest first, with time after the boundary and whether the signer is listed', async () => {
  const { proofRows, offset } = await import('../lib/proofs.ts');
  const m1 = market({ id: '1', lockTs: 1000, endTs: 22600 }), m2 = market({ id: '2', lockTs: 22600, endTs: 44200 });
  const rows = proofRows([m1, m2], {
    '1': [{ kind: 'open', ts: 1134, attestor: '0xAB', tx: 'o1' }, { kind: 'close', ts: 22750, attestor: '0xab', tx: 'c1' }],
    '2': [{ kind: 'open', ts: 22750, attestor: '0xcd', tx: 'o2' }],
  }, ['0xab']);
  assert.deepEqual(rows.map(r => r.tx), ['c1', 'o2', 'o1']);
  assert.deepEqual(rows.map(r => [r.kind, r.after, r.listed]), [['final', 150, true], ['start', 150, false], ['start', 134, true]]);
  assert.equal(offset(134), '+2m 14s');
});

test('a wallet rejection counts as cancelled, a program error never does', async () => {
  const { cancelled } = await import('../lib/errors.ts');
  assert.equal(cancelled(new Error('User rejected the request.')), true);
  assert.equal(cancelled({ message: 'WalletSignTransactionError: Transaction cancelled' }), true);
  assert.equal(cancelled(new Error('AnchorError ... Error Code: EntriesClosed. Error Message: cancelled')), false);
  assert.equal(cancelled(new Error('failed to send transaction: insufficient funds')), false);
});
