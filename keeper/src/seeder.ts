/** Starter bets: a small bet on each side of every market, and collecting what they win (design doc §6.4). */
import type { KeyPairSigner } from '@solana/kit';
import { errorText, log } from './lib/log.ts';
import { due, STATE, type Market, type Position } from './lib/tug.ts';

/** Enough for the bet's account rent and many fees. */
const MIN_SOL = 20_000_000n;
/** Warn below these, before bets have to stop (design doc §6.4.1). */
const WARN_USDC = 15_000_000n, WARN_SOL = 100_000_000n, CENT = 10_000n;
const USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const STOP_BEFORE_LOCK = 60, RETRY = 60, COLLECT_EVERY = 300, NAG_EVERY = 6 * 3_600;

export type SeedDeps = {
  now(): number;
  wallets: [KeyPairSigner, KeyPairSigner];
  /** The usual stake. Smaller if the poorer wallet can't afford it. */
  amount: bigint;
  minStake(): bigint;
  position(m: Market, w: KeyPairSigner): Promise<Position | undefined>;
  balance(w: KeyPairSigner): Promise<bigint>;
  sol(w: KeyPairSigner): Promise<bigint>;
  bet(m: Market, w: KeyPairSigner, side: 0 | 1, amount: bigint): Promise<string>;
  collect(m: Market, w: KeyPairSigner, kind: 'claim' | 'refund'): Promise<string>;
  finished(): Promise<Market[]>;
  alert(text: string): Promise<void>;
};

/** The stake both wallets bet: the usual amount, or what the poorer one holds, in whole cents. Undefined below the minimum. */
export function starterStake(usual: bigint, balances: bigint[], minStake: bigint): bigint | undefined {
  const most = balances.reduce((a, b) => (b < a ? b : a), usual), stake = (most / CENT) * CENT;
  return stake >= minStake && stake > 0n ? stake : undefined;
}

const topUp = (w: string, what: 'USDC' | 'SOL') => what === 'USDC'
  ? `spl-token transfer ${USDC_MINT} 15 ${w} --owner <deployer keypair> -u devnet`
  : `solana transfer ${w} 0.5 --keypair <deployer keypair> -u devnet`;

export function makeSeeder(d: SeedDeps) {
  const done = new Set<string>(), next = new Map<string, number>(), nagged = new Map<string, number>();
  let collectAt = 0;

  /** At most one alert per wallet and reason every 6 hours. */
  async function nag(key: string, text: string): Promise<void> {
    if (d.now() - (nagged.get(key) ?? -Infinity) < NAG_EVERY) return;
    nagged.set(key, d.now());
    await d.alert(text);
  }

  async function seed(m: Market): Promise<void> {
    const key = String(m.id);
    if (m.state !== STATE.open || d.now() > m.lockTs - STOP_BEFORE_LOCK || done.has(key) || d.now() < (next.get(key) ?? 0)) return;
    next.set(key, d.now() + RETRY);
    try {
      const todo: { w: KeyPairSigner; side: 0 | 1 }[] = [];
      for (const i of [0, 1] as const) if (!(await d.position(m, d.wallets[i]))) todo.push({ w: d.wallets[i], side: ((i + Number(m.id % 2n)) % 2) as 0 | 1 });
      if (!todo.length) return void done.add(key);
      const funds = [];
      for (const { w } of todo) funds.push({ w, usdc: await d.balance(w), sol: await d.sol(w) });
      // Both must be able to pay before either does, so a market never gets one side only.
      const stake = starterStake(d.amount, funds.map(f => f.usdc), d.minStake());
      const broke = funds.find(f => f.sol < MIN_SOL) ?? (stake ? undefined : funds.reduce((a, b) => (b.usdc < a.usdc ? b : a)));
      if (broke) {
        const what = broke.sol < MIN_SOL ? 'SOL' : 'USDC';
        return await nag(`${broke.w.address}-hold`, `Wallet ${broke.w.address} is low on devnet ${what}, so starter bets are on hold. Top it up: ${topUp(broke.w.address, what)}`);
      }
      for (const { w, side } of todo) log('starter_bet', { market: m.id, wallet: w.address, side, amount: stake, tx: await d.bet(m, w, side, stake!) });
      done.add(key);
      for (const f of funds) {
        const left = f.usdc - stake!, what = left < WARN_USDC ? 'USDC' : f.sol < WARN_SOL ? 'SOL' : undefined;
        if (what) await nag(`${f.w.address}-low`, `Wallet ${f.w.address} is running low on devnet ${what} for starter bets. Top it up soon: ${topUp(f.w.address, what)}`);
      }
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
