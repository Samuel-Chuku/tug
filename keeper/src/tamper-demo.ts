/**
 * Shows, on devnet, that the program refuses a forged price. Usage:
 *   npm run tamper-demo -- <market id> <path to that market's accepted open proof JSON>
 * Takes a real accepted proof, raises one CoinGecko price by 1%, and submits it as the keeper with the
 * pre-check skipped, so the refusal lands on-chain as a failed transaction anyone can open on Solscan.
 * Safe: it first simulates and stops unless the program would refuse with UnknownAttestor, so a forged
 * proof can never be recorded. It closes the buffer it used. Costs a few devnet transaction fees.
 */
import fs from 'node:fs';
import { appendTransactionMessageInstructions, createTransactionMessage, getBase64EncodedWireTransaction, getSignatureFromTransaction, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners, type Blockhash } from '@solana/kit';
import { exists, getMarket, loadKeypair, outcome, rpc, send } from './lib/chain.ts';
import { env } from './lib/env.ts';
import { toClaim, type Proof } from './lib/proof.ts';
import { bufferPda, closeBufferIx, computeLimitIx, encodeClaim, initBufferIx, OPEN, STATE, submitSnapshotIx, writeBufferIx } from './lib/tug.ts';

const [id, file] = process.argv.slice(2);
if (!/^\d+$/.test(id ?? '') || !file) throw new Error('usage: npm run tamper-demo -- <market id> <open proof JSON>');
const keeper = await loadKeypair(env.keeperKeypair());
const m = await getMarket(BigInt(id));
if (!m || m.state !== STATE.open) throw new Error(`market #${id} must exist and still be open`);

// The forgery: one price up 1% in a copy of the real proof. Everything else, including the signature, is untouched.
const proof: Proof = JSON.parse(fs.readFileSync(file, 'utf8'));
const ctx = JSON.parse(proof.claimData.context), body: string = ctx.extractedParameters.body, coin = m.a.ids[0];
const before = body.match(new RegExp(`"${coin}":\\{"usd":([^{}]+)\\}`))?.[1];
if (!before) throw new Error(`no price for ${coin} in that proof`);
const after = String(Number(before) * 1.01);
ctx.extractedParameters.body = body.replace(`"${coin}":{"usd":${before}}`, `"${coin}":{"usd":${after}}`);
proof.claimData.context = JSON.stringify(ctx);
console.log(`Forged copy: ${coin} $${before} -> $${after}`);

const data = encodeClaim(toClaim(proof));
if (await exists(await bufferPda(m.address, keeper.address, OPEN))) await send(keeper, [await closeBufferIx(keeper, m.address, OPEN)]);
await send(keeper, [await initBufferIx(keeper, m.address, OPEN, data.length)]);
for (let o = 0; o < data.length; o += 900) await send(keeper, [await writeBufferIx(keeper, m.address, OPEN, o, data.subarray(o, o + 900))]);

try {
  const { blockhash, lastValidBlockHeight } = (await rpc('getLatestBlockhash', { commitment: 'confirmed' })).value;
  const submit = await submitSnapshotIx(keeper, m.address, OPEN);
  const tx = await signTransactionMessageWithSigners(pipe(
    createTransactionMessage({ version: 0 }),
    msg => setTransactionMessageFeePayerSigner(keeper, msg),
    msg => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash as Blockhash, lastValidBlockHeight: BigInt(lastValidBlockHeight) }, msg),
    msg => appendTransactionMessageInstructions([computeLimitIx(400_000), submit], msg),
  ));
  const wire = getBase64EncodedWireTransaction(tx), sig = getSignatureFromTransaction(tx);
  // Safety: only send if the program refuses it at the signer check.
  const sim = (await rpc('simulateTransaction', wire, { encoding: 'base64', commitment: 'confirmed' })).value;
  const logs: string = (sim.logs ?? []).join('\n');
  if (!sim.err || !/Error Code: UnknownAttestor/.test(logs)) throw new Error(`stopped: the program did not refuse with UnknownAttestor (${JSON.stringify(sim.err)})`);
  await rpc('sendTransaction', wire, { encoding: 'base64', skipPreflight: true, maxRetries: 5 });
  try { await outcome(sig, lastValidBlockHeight); } catch (e) { console.log(`Refused on-chain as expected: ${e instanceof Error ? e.message : e}`); }
  console.log(`Failed transaction: https://solscan.io/tx/${sig}?cluster=devnet`);
} finally {
  await send(keeper, [await closeBufferIx(keeper, m.address, OPEN)]);
  console.log('Buffer closed.');
}
process.exit(0);
