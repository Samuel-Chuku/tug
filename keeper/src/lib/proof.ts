/** Gets a proven CoinGecko price snapshot and checks it before anything goes on-chain. */
import { fork } from 'node:child_process';
import { hashProofClaimParams, verifyRequestProof } from '@reclaimprotocol/client';
import type { Budget } from './budget.ts';
import { redact } from './env.ts';
import { log } from './log.ts';
import { encodeClaim, PRICE_REGEX, priceParameters, priceUrl, type Claim } from './tug.ts';

export type Proof = {
  claimData: { provider: string; parameters: string; context: string; owner: string; timestampS: number; epoch: number; identifier: string };
  signatures: string[];
  witnesses: { id: string; url: string }[];
};

export const toClaim = (p: Proof): Claim => ({ ...p.claimData, signature: p.signatures[0] });

export function fetchProof(ids: string[], message: string, budget: Budget): Promise<Proof> {
  return new Promise((resolve, reject) => {
    const child = fork(new URL('../zkfetch-worker.ts', import.meta.url), [priceUrl(ids), message], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    let output = '', result: Proof | undefined, error = '';
    const keep = (d: Buffer) => { output = (output + d).slice(-20_000); };
    child.stdout!.on('data', keep);
    child.stderr!.on('data', keep);
    const timer = setTimeout(() => { error = 'zkFetch took longer than 120 s'; child.kill('SIGKILL'); }, 120_000);
    child.on('message', (m: any) => {
      if (m.spent) budget.spend(m.spent);
      if (m.proof) result = m.proof;
      if (m.error) error = m.error;
    });
    child.on('error', e => { error = e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      if (result) return resolve(result);
      const reason = redact(error || `zkFetch exited with ${code}`).slice(0, 400);
      // Never log the raw output: only lines that look like errors, redacted, without the request dump.
      log('zkfetch_failed', { reason, detail: redact(output.split('\n').filter(l => /error/i.test(l)).map(l => l.split('request_json')[0]).slice(-2).join(' | ')).slice(0, 500) });
      reject(new Error(reason));
    });
  });
}

/** Throws unless the program would accept this proof for these coins in this window. */
export async function checkProof(proof: Proof, ids: string[], window: { from: number; to: number }, attestors: string[]): Promise<void> {
  const { claimData: c } = proof;
  if (c.parameters !== priceParameters(ids)) throw new Error('proof is for a different request');
  if (c.timestampS < window.from || c.timestampS > window.to) throw new Error(`proof timestamp is ${c.timestampS - window.from} s from the start of the window`);
  if (!attestors.includes(proof.witnesses[0]?.id.toLowerCase())) throw new Error('proof is from an attestor the program does not know');
  if (encodeClaim(toClaim(proof)).length > 3_072) throw new Error('proof is too large for the buffer');
  const body: Record<string, { usd?: number }> = JSON.parse(JSON.parse(c.context).extractedParameters.body);
  const missing = ids.filter(id => !((body[id]?.usd ?? 0) > 0));
  if (missing.length) throw new Error(`no price for ${missing.join(', ')}`);
  const result = await verifyRequestProof(proof as any, {
    hashes: [{ value: hashProofClaimParams({ url: priceUrl(ids), method: 'GET', responseMatches: [{ type: 'regex', value: PRICE_REGEX }], responseRedactions: [{ regex: PRICE_REGEX }] } as any) as any }],
  } as any);
  if (!result.valid) throw new Error('proof signature is not valid');
}
