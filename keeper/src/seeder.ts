/** Starter bets: a small bet on each side of every market, and collecting what they win (design doc §6.4). */
import type { KeyPairSigner } from '@solana/kit';
import { errorText, log } from './lib/log.ts';
import { due, STATE, type Market, type Position } from './lib/tug.ts';

/** Enough for the bet's account rent and many fees. */
const MIN_SOL = 20_000_000n;
const STOP_BEFORE_LOCK = 60, RETRY = 60, COLLECT_EVERY = 300, NAG_EVERY = 6 * 3_600;

export type SeedDeps = {
  now(): number;
  wallets: [KeyPairSigner, KeyPairSigner];
  amount: bigint;
  position(m: Market, w: KeyPairSigner): Promise<Position | undefined>;
  balance(w: KeyPairSigner): Promise<bigint>;
  sol(w: KeyPairSigner): Promise<bigint>;
  bet(m: Market, w: KeyPairSigner, side: 0 | 1, amount: bigint): Promise<string>;
  collect(m: Market, w: KeyPairSigner, kind: 'claim' | 'refund'): Promise<string>;
  finished(): Promise<Market[]>;
  alert(text: string): Promise<void>;
};

export function makeSeeder(d: SeedDeps) {
  const done = new Set<string>(), next = new Map<string, number>(), nagged = new Map<string, number>();
  let collectAt = 0;

  async function seed(m: Market): Promise<void> {
    const key = String(m.id);
    if (m.state !== STATE.open || d.now() > m.lockTs - STOP_BEFORE_LOCK || done.has(key) || d.now() < (next.get(key) ?? 0)) return;
    next.set(key, d.now() + RETRY);
    try {
      const todo: { w: KeyPairSigner; side: 0 | 1 }[] = [];
      for (const i of [0, 1] as const) if (!(await d.position(m, d.wallets[i]))) todo.push({ w: d.wallets[i], side: ((i + Number(m.id % 2n)) % 2) as 0 | 1 });
      // Both must be able to pay before either does, so a market never gets one side only.
      for (const { w } of todo) {
        const short = (await d.balance(w)) < d.amount ? 'USDC' : (await d.sol(w)) < MIN_SOL ? 'SOL' : undefined;
        if (!short) continue;
        if (d.now() - (nagged.get(w.address) ?? -Infinity) >= NAG_EVERY) {
          nagged.set(w.address, d.now());
          await d.alert(`Wallet ${w.address} is low on devnet ${short}, so starter bets are on hold. Top it up.`);
        }
        return;
      }
      for (const { w, side } of todo) log('starter_bet', { market: m.id, wallet: w.address, side, tx: await d.bet(m, w, side, d.amount) });
      done.add(key);
    } catch (e) {
      log('starter_bet_failed', { market: m.id, error: errorText(e) });
    }
  }

  async function collect(): Promise<void> {
    if (d.now() < collectAt) return;
    collectAt = d.now() + COLLECT_EVERY;
    for (const m of await d.finished()) {
      for (const w of d.wallets) {
        const key = `${m.id}-${w.address}`;
        if (done.has(key)) continue;
        try {
          const kind = due(m, await d.position(m, w));
          if (kind) log('collected', { market: m.id, wallet: w.address, kind, tx: await d.collect(m, w, kind) });
          done.add(key);
        } catch (e) {
          log('collect_failed', { market: m.id, wallet: w.address, error: errorText(e) });
        }
      }
    }
  }

  return { seed, collect };
}
