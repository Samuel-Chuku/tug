// A real Reclaim proof of CoinGecko prices, rebuilt from the devnet transactions that wrote it.
// The repo keeps no copy of CoinGecko data: tests that need a genuine proof read it from Solana when they run,
// and skip if devnet can't be reached. The proof is market #202612113's starting prices (11 Dec 2026).
import { getBase58Encoder } from '@solana/kit';
import { createHash } from 'node:crypto';
import { keccak256, toUtf8Bytes, verifyMessage } from 'ethers';

const RPC = process.env.DEVNET_RPC_URL || 'https://api.devnet.solana.com';
/** The three write_buffer transactions that carried the claim, in order. Their ids, not their contents. */
export const WRITES = [
  '3mBRp1rSTKoSofjyWntGmRAcYc7fUHMmtBs3hHxbHtKKC6RoLhu5r49paUddBQmzhgf8554W6utP4EfKSvZjwDRJ',
  '51VG8ebwwmJof4WyqaLkzP9fCAkmDAbvvDBAKAYT6V1B6dJLN7RFR5Z2U6Wg8p7gsqBtYfmZ1tBsTyLtskKqmwW5',
  '3RmZLCG9SVGExuL811z2zCf4T7iWB6ZYYHMFaRBXa4zdwWMJ11Lq6z8mkUEerE1fbHu965BQW5temyVuMHMSmyAv',
];
const WRITE = createHash('sha256').update('global:write_buffer').digest().subarray(0, 8);

async function rpc(method, params) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } catch (e) { if (attempt >= 1) throw e; }
  }
}

function decodeClaim(b) {
  let o = 0;
  const take = n => { if (o + n > b.length) throw new Error('claim is cut short'); return b.subarray(o, (o += n)); };
  const num = () => take(4).readUInt32LE(), text = () => take(num()).toString();
  const claim = { provider: text(), parameters: text(), context: text(), owner: text(), timestampS: num(), epoch: num(), signature: '0x' + take(65).toString('hex') };
  if (o !== b.length) throw new Error('claim has trailing bytes');
  return claim;
}

/** Rebuilds the claim by placing each write at its offset. */
async function load() {
  const parts = [];
  for (const sig of WRITES) {
    const t = await rpc('getTransaction', [sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0, encoding: 'json' }]);
    if (!t) throw new Error(`devnet no longer has transaction ${sig}`);
    for (const ix of t.transaction.message.instructions) {
      const d = Buffer.from(getBase58Encoder().encode(ix.data));
      if (d.length > 14 && d.subarray(0, 8).equals(WRITE)) parts.push({ at: d.readUInt16LE(8), bytes: d.subarray(14, 14 + d.readUInt32LE(10)) });
    }
  }
  const out = Buffer.alloc(Math.max(...parts.map(p => p.at + p.bytes.length)));
  for (const p of parts) p.bytes.copy(out, p.at);
  const claim = decodeClaim(out);
  const id = keccak256(toUtf8Bytes(`${claim.provider}\n${claim.parameters}\n${claim.context}`));
  const attestor = verifyMessage([id, claim.owner, claim.timestampS, claim.epoch].join('\n'), claim.signature).toLowerCase();
  const url = JSON.parse(claim.parameters).url, ids = new URL(url).searchParams.get('ids').split(',');
  const body = JSON.parse(JSON.parse(claim.context).extractedParameters.body);
  return { claim, attestor, ids, body, bodyText: JSON.parse(claim.context).extractedParameters.body };
}

let cached;
/** The real proof, or undefined if devnet can't be reached (the reason is in `realProofError`). */
export async function realProof() {
  cached ??= load().catch(e => { realProofError = e.message; return undefined; });
  return cached;
}
export let realProofError = '';
