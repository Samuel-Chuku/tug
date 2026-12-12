// One test per rule of submit_snapshot (design doc §5.4). LiteSVM, so the clock can be set.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from 'ethers';
import { LiteSVM, FailedTransactionMetadata } from 'litesvm';
import { appendTransactionMessageInstructions, createTransactionMessage, generateKeyPairSigner, lamports, pipe, setTransactionMessageFeePayerSigner, signTransactionMessageWithSigners } from '@solana/kit';
import * as t from './lib.mjs';
import { realProof, realProofError } from './real-proof.mjs';

const TS = t.SAMPLE_TS;
const attestor = Wallet.createRandom();
const IDS = t.SAMPLE_IDS;
const bodyOf = prices => '{' + IDS.map((id, i) => `"${id}":{"usd":${prices?.[id] ?? i + 1}}`).join(',') + '}';
const e18 = n => BigInt(n) * 10n ** 18n;

async function setup({ lockTs = TS - 10, now, ids = IDS, parameters = t.sampleParameters(), realAttestor } = {}) {
  const svm = new LiteSVM();
  svm.addProgramFromFile(t.PROGRAM, new URL('../target/deploy/tug.so', import.meta.url).pathname);
  const keeper = await generateKeyPairSigner(), stranger = await generateKeyPairSigner();
  for (const k of [keeper, stranger]) svm.airdrop(k.address, lamports(10_000_000_000n));
  const endTs = lockTs + 21600;
  const [config, cb] = await t.configPda(), [market, mb] = await t.marketPda(1);
  const put = (a, data) => svm.setAccount({ address: a, data: new Uint8Array(data), executable: false, lamports: lamports(100_000_000n), programAddress: t.PROGRAM, space: BigInt(data.length) });
  put(config, t.configData({ keeper: keeper.address, attestors: [...(realAttestor ? [realAttestor] : []), attestor.address], bump: cb }));
  put(market, t.marketData({ id: 1, lockTs, endTs, ids, paramsHash: t.paramsHash(parameters), bump: mb }));
  const setNow = s => { const c = svm.getClock(); c.unixTimestamp = BigInt(s); svm.setClock(c); };
  setNow(now ?? lockTs + 60);
  const send = async (who, ...ixs) => {
    svm.expireBlockhash();
    const m = pipe(createTransactionMessage({ version: 0 }), m => setTransactionMessageFeePayerSigner(who, m), m => svm.setTransactionMessageLifetimeUsingLatestBlockhash(m), m => appendTransactionMessageInstructions(ixs, m));
    const r = svm.sendTransaction(await signTransactionMessageWithSigners(m));
    if (r instanceof FailedTransactionMetadata) throw new Error(r.err().toString() + '\n' + r.meta().logs().join('\n'));
    return r;
  };
  const load = async (claim, kind = 0) => {
    const data = t.encodeClaim(claim), buffer = await t.bufferPda(market, keeper.address, kind);
    await send(keeper, t.initBufferIx(keeper, config, market, buffer, kind, data.length));
    for (let o = 0; o < data.length; o += 900) await send(keeper, t.writeBufferIx(keeper, config, buffer, o, data.subarray(o, o + 900)));
    return buffer;
  };
  const submit = async (claim, kind = 0) => { const b = await load(claim, kind); return send(keeper, t.computeIx(), t.submitIx(keeper, config, market, b, kind)); };
  const read = () => t.readMarket(svm.getAccount(market).data);
  return { svm, keeper, stranger, config, market, lockTs, endTs, setNow, send, load, submit, read };
}

const claimWith = (over = {}, body = bodyOf()) => t.sign({ ...t.baseClaim(), context: t.context({ body }), ...over }, attestor);
const rejects = async (p, name) => assert.rejects(p, e => { assert.match(e.message, new RegExp(`Error Code: ${name}\\b`)); return true; });

/** Exact 1e18 fixed point of a decimal string such as 1.8677285857626415e-06, the way the program reads it. */
const e18Of = str => {
  const [m, e = '0'] = str.toLowerCase().split('e'), [w, f = ''] = m.split('.'), exp = Number(e) + 18 - f.length;
  const digits = BigInt(w + f);
  return exp >= 0 ? digits * 10n ** BigInt(exp) : digits / 10n ** BigInt(-exp);
};
/** Setup for a genuine proof read from devnet, or a skip with the reason if devnet is out of reach. */
async function withReal(tc) {
  const r = await realProof();
  if (!r) { tc.skip(`devnet unreachable, so the real-proof check can't run (${realProofError})`); return undefined; }
  return { r, setup: () => setup({ lockTs: r.claim.timestampS - 10, ids: r.ids, parameters: r.claim.parameters, realAttestor: r.attestor }) };
}

test('a real proof is accepted, with exact prices', async tc => {
  const x = await withReal(tc); if (!x) return;
  const s = await x.setup();
  const r = await s.submit(x.r.claim);
  console.log('compute units:', r.computeUnitsConsumed().toString());
  assert.ok(r.computeUnitsConsumed() < 1_400_000n);
  const m = s.read();
  assert.equal(m.openTs, x.r.claim.timestampS);
  const raw = Object.fromEntries([...x.r.bodyText.matchAll(/"([a-z0-9-]+)":\{"usd":([^}]+)\}/g)].map(([, id, p]) => [id, p]));
  x.r.ids.forEach((id, i) => assert.equal(m.prices[i], e18Of(raw[id]), id));
  assert.equal(s.svm.getAccount(await t.bufferPda(s.market, s.keeper.address, 0)).exists, false, 'buffer is closed');
});

test('the real proof fails once any signed byte changes', async tc => {
  const x = await withReal(tc); if (!x) return;
  const c = x.r.claim, flip = h => h.slice(0, -1) + (h.endsWith('0') ? '1' : '0');
  const price = c.context.match(/usd\\":(\d)/);
  await rejects((await x.setup()).submit({ ...c, context: c.context.replace(price[0], price[0].slice(0, -1) + ((+price[1] + 1) % 10)) }), 'UnknownAttestor');
  await rejects((await x.setup()).submit({ ...c, owner: flip(c.owner) }), 'UnknownAttestor');
  await rejects((await x.setup()).submit({ ...c, timestampS: c.timestampS + 1 }), 'UnknownAttestor');
  await rejects((await x.setup()).submit({ ...c, parameters: c.parameters.replace('GET', 'PUT') }), 'ParamsMismatch');
});

test('an unknown attestor key is rejected', async () => {
  const s = await setup();
  await rejects(s.submit(await t.sign({ ...t.baseClaim(), context: t.context({ body: bodyOf() }) }, Wallet.createRandom())), 'UnknownAttestor');
});

test('a high-s signature is rejected', async () => {
  const c = await claimWith(), sig = Buffer.from(c.signature.slice(2), 'hex');
  const n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const s = n - BigInt('0x' + sig.subarray(32, 64).toString('hex'));
  Buffer.from(s.toString(16).padStart(64, '0'), 'hex').copy(sig, 32);
  sig[64] = sig[64] === 27 ? 28 : 27; // still recovers the real attestor, so only the s check can stop it
  await rejects((await setup()).submit({ ...c, signature: '0x' + sig.toString('hex') }), 'HighS');
});

test('a claim for a different request is rejected', async () => {
  const p = t.sampleParameters();
  await rejects((await setup()).submit(await claimWith({ parameters: p.replace('zerebro', 'pepe') })), 'ParamsMismatch');
  await rejects((await setup()).submit(await claimWith({ parameters: p.replace('vs_currencies=usd', 'vs_currencies=eur') })), 'ParamsMismatch');
});

test('the proof timestamp must be inside the window', async () => {
  for (const [off, ok] of [[-1, false], [0, true], [900, true], [901, false]]) {
    const s = await setup();
    const p = s.submit(await claimWith({ timestampS: s.lockTs + off }));
    await (ok ? p : rejects(p, 'OutsideWindow'));
  }
});

test('the on-chain clock must be inside the window', async () => {
  for (const [off, ok] of [[-1, false], [0, true], [900, true], [901, false]]) {
    const s = await setup({ now: TS - 10 + off });
    const p = s.submit(await claimWith());
    await (ok ? p : rejects(p, 'SubmissionOutsideWindow'));
  }
});

test('a backdated proof submitted hours later is rejected', async () => {
  const s = await setup();
  s.setNow(s.lockTs + 3 * 3600);
  await rejects(s.submit(await claimWith({ timestampS: s.lockTs })), 'SubmissionOutsideWindow');
});

test('the close snapshot uses the end of the market', async () => {
  const s = await setup();
  s.setNow(s.endTs + 60);
  await rejects(s.submit(await claimWith({ timestampS: s.lockTs + 5 }), 1), 'OutsideWindow');
  const s2 = await setup();
  await s2.submit(await claimWith());
  s2.setNow(s2.endTs + 60);
  await s2.submit(await claimWith({ timestampS: s2.endTs + 5 }), 1);
  assert.equal(s2.read().closeTs, s2.endTs + 5);
  assert.equal(s2.read().openTs, TS);
});

test('only an earlier snapshot replaces an existing one', async () => {
  const s = await setup();
  await s.submit(await claimWith({ timestampS: s.lockTs + 50 }));
  const b = await s.load(await claimWith({ timestampS: s.lockTs + 50 }));
  await rejects(s.send(s.keeper, t.computeIx(), t.submitIx(s.keeper, s.config, s.market, b, 0)), 'NotEarlier');
  const s2 = await setup();
  await s2.submit(await claimWith({ timestampS: s2.lockTs + 50 }));
  await s2.submit(await claimWith({ timestampS: s2.lockTs + 40 }));
  assert.equal(s2.read().openTs, s2.lockTs + 40);
});

test('keeper-only: a valid proof from any other signer is rejected', async () => {
  const s = await setup();
  const own = await t.bufferPda(s.market, s.stranger.address, 0);
  await rejects(s.send(s.stranger, t.initBufferIx(s.stranger, s.config, s.market, own, 0, 2000)), 'NotKeeper');
  const b = await s.load(await claimWith());
  await rejects(s.send(s.stranger, t.computeIx(), t.submitIx(s.stranger, s.config, s.market, b, 0)), 'NotKeeper');
  await rejects(s.send(s.stranger, t.writeBufferIx(s.stranger, s.config, b, 0, Buffer.from('x'))), 'NotKeeper');
  assert.equal(s.read().openTs, 0);
});

test('a non-TEE proof is rejected', async () => {
  const nonTee = JSON.stringify({ contextAddress: '0x0', contextMessage: 'm', extractedParameters: { body: bodyOf() }, providerHash: '0xcc' });
  await rejects((await setup()).submit(await claimWith({ context: nonTee })), 'BadContext');
});

test('prices planted in contextMessage are never read', async () => {
  const fake = bodyOf(Object.fromEntries(IDS.map(i => [i, 999])));
  const real = bodyOf();
  const plants = {
    'escaped JSON': t.context({ body: real, message: fake }),
    'imitates the next keys': t.context({ body: real, message: `x","extractedParameters":{"body":"${fake}"},"pcr0_k":"` }),
    'extra leading key': `{"a":{"extractedParameters":{"body":${JSON.stringify(fake)}}},` + t.context({ body: real }).slice(1),
    'extra trailing key': t.context({ body: real }).slice(0, -1) + `,"z":{"extractedParameters":{"body":${JSON.stringify(fake)}}}}`,
  };
  for (const [name, ctx] of Object.entries(plants)) {
    const s = await setup();
    await rejects(s.submit(await claimWith({ context: ctx })), 'BadContext');
    assert.deepEqual(s.read().prices, Array(20).fill(0n), name);
  }
  // raw bytes an attestor would not normally sign: a value ending in a backslash, and trailing data
  const good = t.context({ body: real });
  await rejects((await setup()).submit(await claimWith({ context: good.replace('test:open', 'test:open\\\\') })), 'BadContext');
  await rejects((await setup()).submit(await claimWith({ context: good + ' ' })), 'BadContext');
  // quote-free plant: layout is fine, and the stored prices are still the real ones
  const s = await setup();
  await s.submit(await claimWith({ context: t.context({ body: real, message: 'ai16z:{usd:999}' }) }));
  assert.deepEqual(s.read().prices, IDS.map((_, i) => e18(i + 1)));
});

test('a body with a missing, repeated, extra or badly priced coin is rejected', async () => {
  const bad = async (body, code) => rejects((await setup()).submit(await claimWith({}, body)), code);
  await bad(bodyOf().replace(',"zerebro":{"usd":20}', ''), 'BadContext');
  await bad(bodyOf().replace('"zerebro"', '"ai16z"'), 'UnexpectedCoin');
  await bad(bodyOf().replace('"zerebro"', '"zerebro-2"'), 'UnexpectedCoin');
  await bad(bodyOf().replace(/}$/, ',"pepe":{"usd":1}}'), 'BadContext');
  await bad(bodyOf().replace('"zerebro":{"usd":20}', '"zerebro":{}'), 'BadContext');
  for (const p of ['0', '0.0', '1e-30', '1000000000000', '1e12', '-1', 'null', '1e99', '1.2.3', '']) await bad(bodyOf({ bonk: p }), 'BadPrice');
});

test('prices parse exactly: decimals, exponents and ids that share a prefix', async () => {
  const ids = [...IDS]; ids[1] = 'arc-xyz';
  const body = '{' + ids.map(id => `"${id}":{"usd":${{ arc: '2', 'arc-xyz': '5', bonk: '1.5e-5', dogecoin: '2.34E+3', popcat: '0.000012345678901234567' }[id] ?? 1}}`).join(',') + '}';
  const s = await setup({ ids });
  await s.submit(await claimWith({}, body));
  const price = id => s.read().prices[ids.indexOf(id)];
  assert.equal(price('arc'), e18(2));
  assert.equal(price('arc-xyz'), e18(5));
  assert.equal(price('bonk'), 15n * 10n ** 12n);
  assert.equal(price('dogecoin'), e18(2340));
  assert.equal(price('popcat'), 12345678901234n);
});

test('buffer writes must be in order and within total_len', async () => {
  const s = await setup(), b = await t.bufferPda(s.market, s.keeper.address, 0);
  await s.send(s.keeper, t.initBufferIx(s.keeper, s.config, s.market, b, 0, 10));
  await rejects(s.send(s.keeper, t.writeBufferIx(s.keeper, s.config, b, 1, Buffer.alloc(1))), 'BadBufferWrite');
  await rejects(s.send(s.keeper, t.writeBufferIx(s.keeper, s.config, b, 0, Buffer.alloc(11))), 'BadBufferWrite');
  await rejects(s.send(s.keeper, t.computeIx(), t.submitIx(s.keeper, s.config, s.market, b, 0)), 'BadClaim');
});

test('a rejected proof can be closed, and a good one is then accepted', async () => {
  const s = await setup();
  const before = s.svm.getBalance(s.keeper.address);
  await rejects(s.submit(await claimWith({ timestampS: s.lockTs - 1 })), 'OutsideWindow');
  const b = await t.bufferPda(s.market, s.keeper.address, 0);
  await assert.rejects(s.load(await claimWith()), /already in use/); // the stuck buffer blocks a retry
  await s.send(s.keeper, t.closeBufferIx(s.keeper, b, 0));
  assert.equal(s.svm.getAccount(b).exists, false);
  assert.ok(before - s.svm.getBalance(s.keeper.address) < 100_000n, 'rent came back; only fees were spent');
  await s.submit(await claimWith());
  assert.equal(s.read().openTs, TS);
});

test("a different signer can't close someone else's buffer", async () => {
  const s = await setup(), b = await s.load(await claimWith());
  await rejects(s.send(s.stranger, t.closeBufferIx(s.stranger, b, 0)), 'NotSubmitter');
  assert.equal(s.svm.getAccount(b).exists, true);
});
