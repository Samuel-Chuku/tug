/** Solana RPC: reads, and sends that are confirmed before they return. */
import fs from 'node:fs';
import bs58 from './base58.ts';
import { appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createTransactionMessage, getBase64EncodedWireTransaction, getSignatureFromTransaction, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners, type Address, type Blockhash, type Instruction, type KeyPairSigner } from '@solana/kit';
import { env } from './env.ts';
import { log, sleep } from './log.ts';
import { ataPda, computeLimitIx, computePriceIx, configPda, decodeConfig, decodeMarket, decodePosition, marketPda, MARKET_DISC, positionPda, PROGRAM, STATE, type Market, type Position } from './tug.ts';

const PUBLIC_RPC = 'https://api.devnet.solana.com';

/** The program or the RPC refused a transaction. `code` is the Anchor error name, if there is one. */
export class ChainError extends Error {
  code: string | undefined;
  constructor(message: string, logs: string[] = []) {
    const code = logs.join('\n').match(/Error Code: (\w+)/)?.[1];
    super(`${message}${code ? ` [${code}]` : ''}`);
    this.code = code;
  }
}

async function call(url: string, method: string, params: unknown[]): Promise<any> {
  const r = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(30_000),
  });
  if (r.status === 429) throw new Error('rpc rate limit');
  const j: any = await r.json().catch(() => { throw new Error(`rpc http ${r.status}`); });
  if (j.error) throw new ChainError(`${method}: ${j.error.message}`, j.error.data?.logs ?? []);
  return j.result;
}

/** Helius first, three times; then the public endpoint once. Program errors are never retried. */
export async function rpc(method: string, ...params: unknown[]): Promise<any> {
  for (let i = 0; i < 3; i++) {
    try {
      return await call(env.rpcUrl(), method, params);
    } catch (e) {
      if (e instanceof ChainError) throw e;
      await sleep(500 * 2 ** i);
    }
  }
  log('rpc_fallback', { method });
  return call(PUBLIC_RPC, method, params);
}

export const loadKeypair = async (path: string): Promise<KeyPairSigner> =>
  createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(fs.readFileSync(path, 'utf8'))));

/**
 * Waits until a sent transaction is confirmed, fails, or can no longer land because its blockhash expired.
 * Only 'expired' makes a resend safe: `enter` is not idempotent, so resending a transaction that might still land could bet twice.
 */
export async function outcome(sig: string, lastValidBlockHeight: number, call: (method: string, ...params: unknown[]) => Promise<any> = rpc, wait = sleep): Promise<'confirmed' | 'expired'> {
  const status = async () => {
    const st = (await call('getSignatureStatuses', [sig], { searchTransactionHistory: false })).value[0];
    if (st?.err) {
      const tr = await call('getTransaction', sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null);
      throw new ChainError(`transaction ${sig} failed`, tr?.meta?.logMessages ?? []);
    }
    return !!st && st.confirmationStatus !== 'processed';
  };
  for (let i = 0; i < 120; i++) {
    await wait(2_000);
    if (await status()) return 'confirmed';
    // Past its last valid height the transaction can't land; look once more in case it landed just before.
    if (i % 5 === 4 && (await call('getBlockHeight', { commitment: 'confirmed' })) > lastValidBlockHeight) return (await status()) ? 'confirmed' : 'expired';
  }
  throw new Error(`transaction ${sig} was neither confirmed nor expired after 4 minutes; not resending`);
}

/** Sends and waits for confirmation. Resends only once the first try can no longer land. */
export async function send(payer: KeyPairSigner, ixs: Instruction[], units = 200_000): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const { blockhash, lastValidBlockHeight } = (await rpc('getLatestBlockhash', { commitment: 'confirmed' })).value;
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      m => setTransactionMessageFeePayerSigner(payer, m),
      m => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash as Blockhash, lastValidBlockHeight: BigInt(lastValidBlockHeight) }, m),
      m => appendTransactionMessageInstructions([computeLimitIx(units), computePriceIx(10_000), ...ixs], m),
    );
    const tx = await signTransactionMessageWithSigners(message);
    const sig = getSignatureFromTransaction(tx), wire = getBase64EncodedWireTransaction(tx);
    await rpc('sendTransaction', wire, { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 });
    if ((await outcome(sig, lastValidBlockHeight)) === 'confirmed') return sig;
    if (attempt >= 2) throw new Error(`transaction ${sig} expired twice without landing`);
    log('tx_retry', { sig });
  }
}

async function account(a: Address): Promise<Buffer | undefined> {
  const v = (await rpc('getAccountInfo', a, { encoding: 'base64', commitment: 'confirmed' })).value;
  return v ? Buffer.from(v.data[0], 'base64') : undefined;
}

export const exists = async (a: Address): Promise<boolean> => !!(await account(a));

export async function getConfig() {
  const d = await account(await configPda());
  if (!d) throw new Error('the program has no config yet: run `npm run init-config`');
  return decodeConfig(d);
}

export async function getMarket(id: number | bigint): Promise<Market | undefined> {
  const a = await marketPda(id), d = await account(a);
  return d && decodeMarket(a, d);
}

export async function getPosition(market: Address, owner: Address): Promise<Position | undefined> {
  const d = await account(await positionPda(market, owner));
  return d && decodePosition(d);
}

/** Devnet USDC in base units. */
export async function usdcBalance(owner: Address): Promise<bigint> {
  const d = await account(await ataPda(owner));
  return d ? d.readBigUInt64LE(64) : 0n;
}

/** SOL, in lamports. */
export const solBalance = async (owner: Address): Promise<bigint> => BigInt((await rpc('getBalance', owner, { commitment: 'confirmed' })).value);

/** Every market that hasn't settled or voided yet. */
export const openMarkets = (): Promise<Market[]> => marketsIn(STATE.open);

export async function marketsIn(wanted: number): Promise<Market[]> {
  const filter = Buffer.concat([MARKET_DISC]), state = Buffer.from([wanted]);
  const rows = await rpc('getProgramAccounts', PROGRAM, {
    encoding: 'base64', commitment: 'confirmed',
    filters: [{ memcmp: { offset: 0, bytes: bs58(filter) } }, { memcmp: { offset: 16, bytes: bs58(state) } }],
  });
  return rows.map((r: any) => decodeMarket(r.pubkey, Buffer.from(r.account.data[0], 'base64')));
}

/** Re-exported so the app's server routes use the keeper's copy of @solana/kit. */
export { createKeyPairSignerFromBytes, isAddress, type Address, type KeyPairSigner } from '@solana/kit';
