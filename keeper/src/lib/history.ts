/** Rebuilds a market's accepted proofs from Solana transactions alone. */
import { getBase58Encoder, type Address } from '@solana/kit';
import { createHash } from 'node:crypto';
import { rpc } from './chain.ts';
import { bufferPda, PROGRAM, type Claim, type Kind, type Market } from './tug.ts';
import type { Snapshot } from './verify.ts';

const disc = (name: string) => createHash('sha256').update('global:' + name).digest().subarray(0, 8).toString('hex');
const INIT = disc('init_buffer'), WRITE = disc('write_buffer'), SUBMIT = disc('submit_snapshot');

export function decodeClaim(b: Buffer): Claim {
  let o = 0;
  const take = (n: number) => { if (o + n > b.length) throw new Error('claim is cut short'); const s = b.subarray(o, o + n); o += n; return s; };
  const num = () => take(4).readUInt32LE(), text = () => take(num()).toString();
  const provider = text(), parameters = text(), context = text(), owner = text(), timestampS = num(), epoch = num();
  const signature = '0x' + take(65).toString('hex');
  if (o !== b.length) throw new Error('claim has trailing bytes');
  return { provider, parameters, context, owner, timestampS, epoch, signature };
}

export type Call = { program: string; accounts: string[]; data: Buffer };
export type Tx = { sig: string; time: number; calls: Call[] };

/** Replays buffer writes in order. Each successful submit yields one proof. */
export function replay(txs: Tx[], buffer: string): Snapshot[] {
  let bytes = Buffer.alloc(0);
  const out: Snapshot[] = [];
  for (const tx of txs)
    for (const c of tx.calls) {
      if (c.program !== PROGRAM || !c.accounts.includes(buffer)) continue;
      const d = c.data.subarray(0, 8).toString('hex');
      if (d === INIT) bytes = Buffer.alloc(0);
      else if (d === WRITE) bytes = Buffer.concat([bytes, c.data.subarray(14, 14 + c.data.readUInt32LE(10))]);
      else if (d === SUBMIT) out.push({ claim: decodeClaim(bytes), submittedAt: tx.time, tx: tx.sig });
    }
  return out;
}

async function transactions(a: Address): Promise<Tx[]> {
  const rows: any[] = (await rpc('getSignaturesForAddress', a, { limit: 100, commitment: 'confirmed' })).filter((r: any) => !r.err).reverse();
  const out: Tx[] = [];
  for (const r of rows) {
    const t = await rpc('getTransaction', r.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0, encoding: 'json' });
    if (!t) throw new Error(`the RPC no longer has transaction ${r.signature}`);
    const keys: string[] = [...t.transaction.message.accountKeys, ...(t.meta.loadedAddresses?.writable ?? []), ...(t.meta.loadedAddresses?.readonly ?? [])];
    out.push({
      sig: r.signature, time: t.blockTime,
      calls: t.transaction.message.instructions.map((i: any) => ({ program: keys[i.programIdIndex], accounts: i.accounts.map((n: number) => keys[n]), data: Buffer.from(getBase58Encoder().encode(i.data)) })),
    });
  }
  return out;
}

/** The proof behind a market's recorded snapshot, or undefined if none is recorded or found. */
export async function findSnapshot(m: Market, kind: Kind): Promise<Snapshot | undefined> {
  const recorded = kind === 0 ? m.openTs : m.closeTs, submitter = kind === 0 ? m.openSubmitter : m.closeSubmitter;
  if (!recorded) return undefined;
  const buffer = await bufferPda(m.address, submitter, kind);
  return replay(await transactions(buffer), buffer).find(s => s.claim.timestampS === recorded);
}
