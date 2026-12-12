// The app's verifier must agree with the command line one on every market, good or bad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
// @ts-ignore
import * as onchain from '../../tests/lib.mjs';
import { realProof, realProofError } from '../../tests/real-proof.mjs';
import * as cli from '../../keeper/src/lib/verify.ts';
import { decodeClaim as cliDecode, replay as cliReplay } from '../../keeper/src/lib/history.ts';
import { encodeClaim, paramsHash, priceParameters as cliParameters } from '../../keeper/src/lib/tug.ts';
import * as web from '../lib/verify.ts';

const { Wallet } = createRequire(new URL('../../tests/lib.mjs', import.meta.url))('ethers');
const attestor = Wallet.createRandom(), KNOWN = attestor.address.toLowerCase(), IDS: string[] = onchain.SAMPLE_IDS;
const LOCK = 1_800_000_000, END = LOCK + 21_600, ONE = 10n ** 18n;
const split = (a: string, b: string) => [...Array(10).fill(a), ...Array(10).fill(b)];
const claim = (p: string[], ts: number, over = {}, who = attestor) => onchain.sign({ provider: 'http', parameters: cliParameters(IDS), context: onchain.context({ body: '{' + IDS.map((id, i) => `"${id}":{"usd":${p[i]}}`).join(',') + '}' }), owner: '0x' + '1'.repeat(40), timestampS: ts, epoch: 1, ...over }, who);

async function base(over: any = {}, extra: any = {}): Promise<any> {
  const side = (label: string, ids: string[]) => ({ label, ids, weights: Array(10).fill(1000) });
  return {
    market: { id: 1n, address: 'm', state: 1, lockTs: LOCK, endTs: END, a: side('AAA', IDS.slice(0, 10)), b: side('BBB', IDS.slice(10)), paramsHash: paramsHash(IDS), openTs: LOCK + 100, closeTs: END + 100, poolA: 5_000_000n, poolB: 5_000_000n, feePaid: 200_000n, winner: 0, rA: ONE / 5n, rB: ONE / 10n, ...over },
    toleranceS: 900, voidGraceS: 7200, onChainAttestors: [KNOWN], reclaimAttestors: [KNOWN],
    open: { claim: await claim(split('1', '1'), LOCK + 100), submittedAt: LOCK + 150, tx: 't' }, close: { claim: await claim(split('1.2', '1.1'), END + 100), submittedAt: END + 150, tx: 't' }, ...extra,
  };
}
const asApp = (x: any) => ({ ...x, market: JSON.parse(JSON.stringify(x.market, (_, v) => (typeof v === 'bigint' ? String(v) : v))) });

test('both verifiers give the same report', async () => {
  const forged = { claim: await claim(split('1', '1'), LOCK + 100, {}, Wallet.createRandom()), submittedAt: LOCK + 150, tx: 't' };
  const cases: [any, boolean][] = [
    [await base(), true], [await base({ rA: 1n }), false], [await base({ winner: 1 }), false], [await base({ feePaid: 900_000n }), false], [await base({}, { open: forged }), false], [await base({}, { close: undefined }), false],
    [await base({ state: 2, winner: 255 }), false], [await base({ state: 2, winner: 255, poolB: 0n }), true], [await base({ paramsHash: 'ab'.repeat(32) }), false], [await base({ state: 0, closeTs: 0 }, { close: undefined }), true], [await base({}, { reclaimAttestors: [] }), false], [await base({}, { reclaimAttestors: undefined }), true],
  ];
  for (const [x, ok] of cases) {
    const a = cli.verifyMarket(x), b = web.verifyMarket(asApp(x));
    assert.deepEqual(b, a); assert.equal(b.checks.every(c => c.ok), ok);
  }
});

test('verify checks are grouped into starting prices, final prices and result', async () => {
  const { checks } = web.verifyMarket(asApp(await base())), g = web.groupChecks(checks);
  assert.deepEqual(g.map(x => x.title), ['Starting prices', 'Final prices', 'Result']);
  assert.equal(g.reduce((n, x) => n + x.checks.length, 0), checks.length); // nothing lost or doubled
  assert.ok(g[0].checks.every(c => !/^(Start|End): /.test(c.name)) && g[0].checks.length === g[1].checks.length);
  assert.deepEqual(web.groupChecks([{ ok: false, name: 'Voiding was right' }]).map(x => x.title), ['Result']);
});

test('the app reads the real proof the same way', async t => {
  const r = await realProof();
  if (!r) return t.skip(`devnet unreachable, so the real-proof check can't run (${realProofError})`);
  const c = r.claim;
  assert.equal(web.recoverSigner(c), onchain.SAMPLE_ATTESTOR); assert.equal(web.priceParameters(r.ids), c.parameters);
  assert.deepEqual(web.decodeClaim(encodeClaim(c)), c); assert.deepEqual(web.decodeClaim(encodeClaim(c)), cliDecode(encodeClaim(c)));
});

test('the app rebuilds proofs from transactions the same way', async () => {
  const claim = { ...onchain.baseClaim(), context: onchain.context({ body: '{' + IDS.map((id, i) => `"${id}":{"usd":${i + 1}.25}`).join(',') + '}' }), signature: '0x' + '1b'.repeat(65) };
  const bytes = encodeClaim(claim), P = onchain.PROGRAM, k: any = { address: P }, buf: any = 'BUF';
  const call = (ix: any) => ({ program: P as string, accounts: ix.accounts.map((a: any) => a.address as string), data: Buffer.from(ix.data) });
  const txs = [
    { sig: '1', time: 1, calls: [call(onchain.initBufferIx(k, P, P, buf, 0, bytes.length))] }, { sig: '2', time: 2, calls: [call(onchain.writeBufferIx(k, P, buf, 0, bytes.subarray(0, 900)))] },
    { sig: '3', time: 3, calls: [call(onchain.writeBufferIx(k, P, buf, 900, bytes.subarray(900)))] }, { sig: '4', time: 4, calls: [call(onchain.submitIx(k, P, P, buf, 0))] },
  ];
  const r = web.replay(txs, buf); assert.equal(r.length, 1); assert.deepEqual(r, cliReplay(txs, buf)); assert.deepEqual(r[0].claim, claim);
});
