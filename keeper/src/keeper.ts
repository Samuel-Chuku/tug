/** Wires the keeper's logic to the real chain, Reclaim, CoinGecko and disk. */
import fs from 'node:fs';
import type { KeyPairSigner } from '@solana/kit';
import { CAP, fileBudget, WARN, type Budget } from './lib/budget.ts';
import { ChainError, exists, getConfig, getMarket, send } from './lib/chain.ts';
import { alert } from './lib/log.ts';
import { checkProof, fetchProof, toClaim, type Proof } from './lib/proof.ts';
import { refuseForgery } from './lib/forgery.ts';
import { log } from './lib/log.ts';
import { bufferPda, closeBufferIx, createMarketIx, encodeClaim, initBufferIx, settleIx, submitSnapshotIx, voidIfStaleIx, writeBufferIx, type Kind, type Market } from './lib/tug.ts';
import { buildDuel, type MakerDeps } from './market-maker.ts';
import type { SnapDeps } from './snapshotter.ts';

const STATE_DIR = new URL('../state/', import.meta.url), CHUNK = 900;
export const now = (): number => Math.floor(Date.now() / 1000);

export function realBudget(): Budget {
  const b = fileBudget(new URL('zkfetch-budget.json', STATE_DIR).pathname);
  return { ...b, spend(n) { const total = b.spend(n); if ([WARN, CAP].some(x => total >= x && total - n < x)) void alert(`zkFetch budget: ${total} of ${CAP} used this month.`); return total; } };
}

export const makerDeps = (keeper: KeyPairSigner): MakerDeps => ({
  now, getMarket, buildDuel, alert,
  create: async m => send(keeper, [await createMarketIx(keeper, m)]),
});

/** Writes the proof to a fresh buffer and submits it. A buffer left by a rejected proof is closed first. */
export async function submitProof(keeper: KeyPairSigner, m: Market, kind: Kind, proof: Proof): Promise<string> {
  const data = encodeClaim(toClaim(proof));
  if (await exists(await bufferPda(m.address, keeper.address, kind))) await send(keeper, [await closeBufferIx(keeper, m.address, kind)]);
  await send(keeper, [await initBufferIx(keeper, m.address, kind, data.length)]);
  for (let o = 0; o < data.length; o += CHUNK) await send(keeper, [await writeBufferIx(keeper, m.address, kind, o, data.subarray(o, o + CHUNK))]);
  return send(keeper, [await submitSnapshotIx(keeper, m.address, kind)], 400_000);
}

export function snapDeps(keeper: KeyPairSigner, attestors: () => string[], treasury: () => string): SnapDeps {
  const budget = realBudget(), dir = new URL('proofs/', STATE_DIR);
  const file = (m: Market, kind: Kind) => new URL(`${m.id}-${kind === 0 ? 'open' : 'close'}.json`, dir);
  return {
    now, budget, alert,
    loadProof: (m, k) => (fs.existsSync(file(m, k)) ? JSON.parse(fs.readFileSync(file(m, k), 'utf8')) : undefined),
    saveProof: (m, k, p) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(m, k), JSON.stringify(p, null, 2)); },
    fetchProof: (ids, message) => fetchProof(ids, message, budget),
    checkProof: (p, ids, w) => checkProof(p, ids, w, attestors()),
    submit: async (m, k, p) => {
      try {
        return await submitProof(keeper, m, k, p);
      } catch (e) {
        // A proof the program refused is no use again: forget it so the next try fetches a new one.
        if (e instanceof ChainError && e.code) fs.rmSync(file(m, k), { force: true });
        throw e;
      }
    },
    settle: async m => send(keeper, [await settleIx(m, treasury() as any)]),
    void: async m => send(keeper, [await voidIfStaleIx(m.address)]),
    forgery: async (m, p) => {
      const mark = new URL(`${m.id}-forged.txt`, dir);
      if (fs.existsSync(mark)) return;
      const r = await refuseForgery(keeper, m, p);
      fs.writeFileSync(mark, r.sig);
      log('forgery_refused', { market: m.id, coin: r.coin, tx: r.sig });
    },
  };
}

export { getConfig };
