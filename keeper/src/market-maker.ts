/** Creates each market 6 hours before it locks (design doc §6.1). */
import { DENYLIST, DUELS, type Duel } from './duels.ts';
import { pickBaskets, weights } from './lib/basket.ts';
import { categoryCoins, unpriced, type Coin } from './lib/coingecko.ts';
import { log } from './lib/log.ts';
import { paramsHash, type Market, type Side } from './lib/tug.ts';

export const SIX_H = 21_600, HOUR = 3_600;
/** Don't open a market with less entry time than this. */
const MIN_ENTRY = 600;

/** yyyymmdd of the lock, then 0-3 for the 00, 06, 12 and 18 UTC locks. Demo markets use 4-9. */
export function marketId(lockTs: number, slot = new Date(lockTs * 1000).getUTCHours() / 6): number {
  return Number(new Date(lockTs * 1000).toISOString().slice(0, 10).replaceAll('-', '')) * 10 + slot;
}

/** The lock time whose market should be open for entries now, if any. */
export function slotToCreate(now: number, lockHours: number[]): number | undefined {
  for (let lock = (Math.floor(now / SIX_H) + 1) * SIX_H; lock - now <= SIX_H; lock += SIX_H) {
    if (lockHours.includes(new Date(lock * 1000).getUTCHours()) && lock - now >= MIN_ENTRY) return lock;
  }
  return undefined;
}

/** Baskets for exactly this duel, or undefined if either side can't fill 10 coins. */
export async function buildPair(duel: Duel, denied: Set<string>): Promise<{ a: Side; b: Side } | undefined> {
  const a = await categoryCoins(duel.a.category), b = await categoryCoins(duel.b.category);
  let picked = pickBaskets(a, b, denied);
  const bad = picked ? new Set(await unpriced([...picked.a, ...picked.b].map(c => c.id))) : new Set<string>();
  if (bad.size) picked = pickBaskets(a.filter(c => !bad.has(c.id)), b.filter(c => !bad.has(c.id)), denied);
  if (!picked) return undefined;
  const side = (label: string, coins: Coin[]): Side => ({ label, ids: coins.map(c => c.id), weights: weights(coins.map(c => c.market_cap!)) });
  return { a: side(duel.a.label, picked.a), b: side(duel.b.label, picked.b) };
}

/** Every coin in a denylisted category. */
export async function deniedCoins(): Promise<Set<string>> {
  const denied = new Set<string>();
  for (const c of DENYLIST) for (const coin of await categoryCoins(c, 250, false)) denied.add(coin.id);
  return denied;
}

export async function buildDuel(seed: number): Promise<{ a: Side; b: Side }> {
  const denied = await deniedCoins();
  for (let n = 0; n < DUELS.length; n++) {
    const duel = DUELS[(seed + n) % DUELS.length], built = await buildPair(duel, denied);
    if (built) return built;
    log('duel_skipped', { duel: `${duel.a.label} vs ${duel.b.label}` });
  }
  throw new Error('no duel has two full baskets');
}

export type MakerDeps = {
  now(): number;
  getMarket(id: number): Promise<Market | undefined>;
  buildDuel(seed: number): Promise<{ a: Side; b: Side }>;
  create(m: { id: number; a: Side; b: Side; lockTs: number; endTs: number }): Promise<string>;
  alert(text: string): Promise<void>;
};

/** Safe to call twice: the second call finds the market and stops. */
export async function ensureMarket(d: MakerDeps, lockTs: number, length = SIX_H, id = marketId(lockTs)): Promise<'exists' | 'created'> {
  if (await d.getMarket(id)) return 'exists';
  const { a, b } = await d.buildDuel(Math.floor(lockTs / SIX_H));
  const tx = await d.create({ id, a, b, lockTs, endTs: lockTs + length });
  const m = await d.getMarket(id);
  if (!m || m.paramsHash !== paramsHash([...m.a.ids, ...m.b.ids])) await d.alert(`Market #${id}: the on-chain request doesn't match its coins. It can't settle.`);
  await d.alert(`Market #${id} created: ${a.label} vs ${b.label}, locks at ${new Date(lockTs * 1000).toISOString().slice(0, 16)}Z. tx ${tx}`);
  return 'created';
}
