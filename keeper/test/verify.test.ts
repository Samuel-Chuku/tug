import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type { Address } from '@solana/kit';
// @ts-ignore
import * as onchain from '../../tests/lib.mjs';
import { realProof, realProofError } from '../../tests/real-proof.mjs';
import { decodeClaim, replay, type Tx } from '../src/lib/history.ts';
import { PROGRAM, paramsHash, priceParameters, encodeClaim, type Claim, type Market } from '../src/lib/tug.ts';
import { parseE18, pricesIn, recoverSigner, verifyMarket, type Input } from '../src/lib/verify.ts';

const { Wallet } = createRequire(new URL('../../tests/lib.mjs', import.meta.url))('ethers');
const attestor = Wallet.createRandom(), KNOWN = attestor.address.toLowerCase();
const IDS: string[] = onchain.SAMPLE_IDS, LOCK = 1_800_000_000, END = LOCK + 21_600, ONE = 10n ** 18n;

const bodyOf = (p: string[]) => '{' + IDS.map((id, i) => `"${id}":{"usd":${p[i]}}`).join(',') + '}';
const claim = (prices: string[], ts: number, who = attestor, over: Partial<Claim> = {}): Promise<Claim> =>
  onchain.sign({ provider: 'http', parameters: priceParameters(IDS), context: onchain.context({ body: bodyOf(prices) }), owner: '0x' + '1'.repeat(40), timestampS: ts, epoch: 1, ...over }, who);
const split = (a: string, b: string) => [...Array(10).fill(a), ...Array(10).fill(b)];

/** A settled market in which A gained 20% and B 10%. */
async function good(close = split('1.2', '1.1'), over: Partial<Market> = {}): Promise<Input> {
  const side = (label: string, ids: string[]) => ({ label, ids, weights: Array(10).fill(1000) });
  const market: Market = {
    address: 'm' as Address, id: 1n, state: 1, lockTs: LOCK, endTs: END, a: side('AAA', IDS.slice(0, 10)), b: side('BBB', IDS.slice(10)), paramsHash: paramsHash(IDS), openTs: LOCK + 100, openSubmitter: 'k' as Address,
    closeTs: END + 100, closeSubmitter: 'k' as Address, poolA: 5_000_000n, poolB: 5_000_000n, feePaid: 200_000n, winner: 0, rA: ONE / 5n, rB: ONE / 10n, claimsLeft: 0, ...over,
  };
  return {
    market, toleranceS: 900, voidGraceS: 7200, onChainAttestors: [KNOWN], reclaimAttestors: [KNOWN],
    open: { claim: await claim(split('1', '1'), LOCK + 100), submittedAt: LOCK + 150, tx: 't' }, close: { claim: await claim(close, END + 100), submittedAt: END + 150, tx: 't' },
  };
}
const failures = (x: Input) => verifyMarket(x).checks.filter(c => !c.ok).map(c => c.name);
const fails = (x: Input, name: RegExp) => assert.ok(failures(x).some(n => name.test(n)), `expected ${name} in ${JSON.stringify(failures(x))}`);

test('the real proof: signer, prices and encoding all check out', async t => {
  const r = await realProof();
  if (!r) return t.skip(`devnet unreachable, so the real-proof check can't run (${realProofError})`);
  const c: Claim = r.claim;
  assert.equal(recoverSigner(c), onchain.SAMPLE_ATTESTOR);
  assert.notEqual(recoverSigner({ ...c, timestampS: c.timestampS + 1 }), onchain.SAMPLE_ATTESTOR);
  const raw = Object.fromEntries([...r.bodyText.matchAll(/"([a-z0-9-]+)":\{"usd":([^}]+)\}/g)].map(([, id, p]) => [id, p]));
  assert.equal(pricesIn(c).size, 20); for (const id of r.ids) assert.equal(pricesIn(c).get(id), raw[id], id);
  assert.deepEqual(decodeClaim(encodeClaim(c)), c);
});

test('prices parse exactly as the program parses them', () => {
  for (const [s, v] of [['1', ONE], ['0.5', ONE / 2n], ['1.5e-5', 15n * 10n ** 12n], ['2.34E+3', 2340n * ONE], ['0.000012345678901234567', 12345678901234n], ['1.8677285857626415e-06', 1867728585762n]] as const) assert.equal(parseE18(s), v);
  for (const s of ['', '-1', 'abc', '1.2.3', '.', 'null']) assert.throws(() => parseE18(s));
});

test('a correct settlement passes every check', async () => {
  const x = await good(), r = verifyMarket(x);
  assert.deepEqual(failures(x), []); assert.ok(r.checks.length >= 18); assert.deepEqual([r.rA, r.rB], [ONE / 5n, ONE / 10n]);
});

test('a wrong return, winner or fee is caught', async () => {
  fails(await good(undefined, { rA: ONE / 5n + 1n }), /AAA: return/); fails(await good(undefined, { rB: 0n }), /BBB: return/);
  fails(await good(undefined, { winner: 1 }), /Winner/); fails(await good(undefined, { feePaid: 500_001n }), /Fee/);
});

test('a forged, altered or unlisted proof is caught', async () => {
  const x = await good();
  fails({ ...x, open: { ...x.open!, claim: await claim(split('1', '1'), LOCK + 100, Wallet.createRandom()) } }, /Start: signed by an attestor/);
  const c = x.close!.claim;
  fails({ ...x, close: { ...x.close!, claim: { ...c, context: c.context.replace('1.2', '1.3') } } }, /End: signed by an attestor/);
  fails({ ...x, reclaimAttestors: ['0x' + '2'.repeat(40)] }, /published list/);
  fails({ ...x, close: { ...x.close!, claim: { ...c, signature: '0x' + '00'.repeat(65) } } }, /End: signed by/);
});

test('a proof for other coins or another currency is caught', async () => {
  for (const parameters of [priceParameters([...IDS.slice(1), 'pepe']), priceParameters(IDS).replace('=usd', '=eur')]) {
    const x = await good();
    fails({ ...x, open: { ...x.open!, claim: await claim(split('1', '1'), LOCK + 100, attestor, { parameters }) } }, /exactly these 20 coins/);
  }
});

test('a proof outside its window, or not the recorded one, is caught', async () => {
  const x = await good();
  fails({ ...x, open: { ...x.open!, claim: await claim(split('1', '1'), LOCK - 1) } }, /prices proven within/);
  fails({ ...x, close: { ...x.close!, submittedAt: END + 901 } }, /reached Solana within/);
  fails({ ...x, close: { ...x.close!, claim: await claim(split('1.2', '1.1'), END + 101) } }, /the market recorded/);
  fails({ ...x, close: undefined }, /End: proof found/);
});

test('a void is right only for a missing snapshot, an empty side or a tie', async () => {
  fails(await good(undefined, { state: 2, winner: 255 }), /Voiding/);
  assert.deepEqual(failures(await good(undefined, { state: 2, winner: 255, poolB: 0n })), []);
  assert.deepEqual(failures(await good(split('1.2', '1.2'), { state: 2, winner: 255, rB: ONE / 5n })), []);
  assert.deepEqual(failures({ ...(await good(undefined, { state: 2, winner: 255, closeTs: 0 })), close: undefined }), []);
  fails(await good(split('1.2', '1.2'), { rB: ONE / 5n }), /Settling was right/);
});

test('an open market has nothing to fail yet', async () => {
  assert.deepEqual(failures({ ...(await good(undefined, { state: 0, openTs: 0, closeTs: 0 })), open: undefined, close: undefined }), []);
});

test('proofs are rebuilt from transactions, ignoring rejected attempts and other programs', async () => {
  const c = await claim(split('1', '1'), LOCK + 100), bytes = encodeClaim(c), bad = encodeClaim(await claim(split('9', '9'), LOCK + 100));
  const k: any = { address: PROGRAM }, buf = 'BUF' as Address;
  const call = (ix: any) => ({ program: PROGRAM as string, accounts: ix.accounts.map((a: any) => a.address as string), data: Buffer.from(ix.data) });
  const init = (n: number) => call(onchain.initBufferIx(k, PROGRAM, PROGRAM, buf, 0, n)), write = (o: number, b: Buffer) => call(onchain.writeBufferIx(k, PROGRAM, buf, o, b));
  const txs: Tx[] = [
    { sig: '1', time: 1, calls: [init(bad.length), write(0, bad)] }, { sig: '2', time: 2, calls: [call(onchain.closeBufferIx(k, buf, 0))] },
    { sig: '3', time: 3, calls: [init(bytes.length)] }, { sig: '4', time: 4, calls: [write(0, bytes.subarray(0, 900)), { ...write(900, bad), program: 'other' }] },
    { sig: '5', time: 5, calls: [write(900, bytes.subarray(900))] }, { sig: '6', time: 6, calls: [call(onchain.submitIx(k, PROGRAM, PROGRAM, buf, 0))] },
  ];
  assert.deepEqual(replay(txs, buf), [{ claim: c, submittedAt: 6, tx: '6' }]);
});
