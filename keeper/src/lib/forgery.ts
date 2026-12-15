/**
 * Proves, on-chain, that the program refuses a forged price (design doc §4.5, EVALUATION.md E7).
 * Takes a real accepted proof, raises one CoinGecko price by 1%, and submits it as the keeper with the
 * pre-check skipped, so the refusal lands as a failed transaction on the market's account.
 * Safe: it simulates first and only sends if the program refuses with UnknownAttestor, so a forgery can
 * never be recorded. It closes the buffer it used.
 */
import { appendTransactionMessageInstructions, createTransactionMessage, getBase64EncodedWireTransaction, getSignatureFromTransaction, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners, type Blockhash, type KeyPairSigner } from '@solana/kit';
import { exists, outcome, rpc, send } from './chain.ts';
import { toClaim, type Proof } from './proof.ts';
import { bufferPda, closeBufferIx, computeLimitIx, encodeClaim, initBufferIx, OPEN, submitSnapshotIx, writeBufferIx, type Market } from './tug.ts';

/** A copy of the proof with one coin's price raised by 1%. The signature is untouched. */
export function forge(proof: Proof, coin: string): { proof: Proof; before: string; after: string } {
  const ctx = JSON.parse(proof.claimData.context), body: string = ctx.extractedParameters.body;
  const before = body.match(new RegExp(`"${coin}":\\{"usd":([^{}]+)\\}`))?.[1];
  if (!before) throw new Error(`no price for ${coin} in that proof`);
  const after = String(Number(before) * 1.01);
  ctx.extractedParameters.body = body.replace(`"${coin}":{"usd":${before}}`, `"${coin}":{"usd":${after}}`);
  return { proof: { ...proof, claimData: { ...proof.claimData, context: JSON.stringify(ctx) } }, before, after };
}

/** Sends the forged copy and returns the failed transaction's signature. Throws if the program would not refuse it. */
export async function refuseForgery(keeper: KeyPairSigner, m: Market, real: Proof): Promise<{ sig: string; coin: string; before: string; after: string }> {
  const coin = m.a.ids[0], f = forge(real, coin), data = encodeClaim(toClaim(f.proof));
  if (await exists(await bufferPda(m.address, keeper.address, OPEN))) await send(keeper, [await closeBufferIx(keeper, m.address, OPEN)]);
  await send(keeper, [await initBufferIx(keeper, m.address, OPEN, data.length)]);
  try {
    for (let o = 0; o < data.length; o += 900) await send(keeper, [await writeBufferIx(keeper, m.address, OPEN, o, data.subarray(o, o + 900))]);
    const { blockhash, lastValidBlockHeight } = (await rpc('getLatestBlockhash', { commitment: 'confirmed' })).value;
    const submit = await submitSnapshotIx(keeper, m.address, OPEN);
    const tx = await signTransactionMessageWithSigners(pipe(
      createTransactionMessage({ version: 0 }),
      msg => setTransactionMessageFeePayerSigner(keeper, msg),
      msg => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash as Blockhash, lastValidBlockHeight: BigInt(lastValidBlockHeight) }, msg),
      msg => appendTransactionMessageInstructions([computeLimitIx(400_000), submit], msg),
    ));
    const wire = getBase64EncodedWireTransaction(tx), sig = getSignatureFromTransaction(tx);
    const sim = (await rpc('simulateTransaction', wire, { encoding: 'base64', commitment: 'confirmed' })).value;
    if (!sim.err || !/Error Code: UnknownAttestor/.test((sim.logs ?? []).join('\n'))) throw new Error(`stopped: the program would not refuse it with UnknownAttestor (${JSON.stringify(sim.err)})`);
    await rpc('sendTransaction', wire, { encoding: 'base64', skipPreflight: true, maxRetries: 5 });
    await outcome(sig, lastValidBlockHeight).catch(() => undefined); // failing is the expected result
    return { sig, coin, before: f.before, after: f.after };
  } finally {
    await send(keeper, [await closeBufferIx(keeper, m.address, OPEN)]);
  }
}
