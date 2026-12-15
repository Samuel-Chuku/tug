/**
 * Server only: the two things the app signs itself (design doc §4.5).
 * - quickTug: creates a 5-minute market with the keeper key (KEEPER_SECRET_KEY).
 * - fund: the judge faucet, from a separate faucet wallet (FAUCET_SECRET_KEY). Never the deployer.
 * Both keys are Vercel env values (JSON byte arrays). They are never logged or returned.
 */
import { createKeyPairSignerFromBytes, getMarket, isAddress, openMarkets, send, solBalance, usdcBalance, type Address, type KeyPairSigner } from '../../keeper/src/lib/chain.ts';
import { createAtaIx, createMarketIx, isQuick, QUICK_S, transferSolIx, transferUsdcIx, type Side } from '../../keeper/src/lib/tug.ts';
import { buildPair, deniedCoins } from '../../keeper/src/market-maker.ts';
import { DUELS } from '../../keeper/src/duels.ts';
import { getMarkets } from './server.ts';

/** Every quick tug the app knows of (the newest 20), in any state. */
const allQuick = async () => (await getMarkets()).filter(m => isQuick(m));

/** Entry window of a quick tug, and how much of it must be left to join one instead of starting another. */
export const QUICK_ENTRY_S = 120, JOIN_MIN_LEFT_S = 45, MAX_QUICK_OPEN = 3;
/** Each quick tug costs about 2 of the month's zkFetch proofs, so at most this many start in any 24 hours. */
export const MAX_QUICK_PER_DAY = Math.max(0, Math.min(20, Number(process.env.QUICK_TUGS_PER_DAY ?? 5) || 5));
const USDC = 1_000_000n, FAUCET_BIG = 10n * USDC, FAUCET_SMALL = 5n * USDC, BIG_WHILE_ABOVE = 200n * USDC;
const SOL_GIFT = 10_000_000n, SOL_ENOUGH = 5_000_000n;

export class OpsError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

const signers = new Map<string, Promise<KeyPairSigner>>();
function signer(name: 'KEEPER_SECRET_KEY' | 'FAUCET_SECRET_KEY'): Promise<KeyPairSigner> {
  let s = signers.get(name);
  if (!s) {
    const raw = process.env[name];
    if (!raw) throw new OpsError(503, name === 'KEEPER_SECRET_KEY' ? 'Quick tugs are not switched on yet.' : 'The test-money faucet is not switched on yet.');
    let bytes: Uint8Array;
    try { bytes = new Uint8Array(JSON.parse(raw)); } catch { throw new OpsError(503, `${name} is not a keypair byte array.`); }
    s = createKeyPairSignerFromBytes(bytes);
    signers.set(name, s);
  }
  return s;
}

const now = () => Math.floor(Date.now() / 1000);

// ---- quick tugs

let denied: { at: number; set: Promise<Set<string>> } | undefined;
const baskets = new Map<number, { at: number; pair: Promise<{ a: Side; b: Side } | undefined> }>();
const KEEP = 30 * 60_000;

function pairFor(i: number) {
  if (!denied || Date.now() - denied.at > KEEP) denied = { at: Date.now(), set: deniedCoins() };
  let hit = baskets.get(i);
  if (!hit || Date.now() - hit.at > KEEP) {
    hit = { at: Date.now(), pair: denied.set.then(d => buildPair(DUELS[i], d)) };
    hit.pair.catch(() => baskets.delete(i));
    baskets.set(i, hit);
  }
  return hit.pair;
}

export const quickId = (lockTs: number, duel: number): number => lockTs * 100 + duel;
export const quickDuel = (id: number | bigint): number => Number(BigInt(id) % 100n);

/** Returns a quick tug for this duel that still takes bets: an open one, or a new one. Safe to call twice. */
export async function quickTug(duel: number): Promise<{ id: string; created: boolean }> {
  if (!Number.isInteger(duel) || duel < 0 || duel >= DUELS.length) throw new OpsError(400, 'Pick one of the listed match-ups.');
  const keeper = await signer('KEEPER_SECRET_KEY');
  const t = now(), entering = (await openMarkets()).filter(m => isQuick(m) && m.lockTs > t);
  const join = entering.find(m => quickDuel(m.id) === duel && m.lockTs - t >= JOIN_MIN_LEFT_S);
  if (join) return { id: String(join.id), created: false };
  // Every quick tug, settled or not, from the chain itself: the limit holds across servers.
  const today = (await allQuick()).filter(m => m.lockTs > t - 86_400).sort((a, b) => a.lockTs - b.lockTs);
  if (today.length >= MAX_QUICK_PER_DAY) {
    const next = new Date((today[0].lockTs + 86_400) * 1000).toISOString().slice(11, 16), open = entering.sort((a, b) => b.lockTs - a.lockTs)[0];
    throw new OpsError(429, `Today's ${MAX_QUICK_PER_DAY} quick tugs have run, to save price-proof quota. ${open ? 'One is still taking bets: join it.' : `The next one can start at ${next} UTC.`} Every past result is on the Past markets page, and Verify works on all of them.`, open ? { join: String(open.id) } : {});
  }
  if (entering.length >= MAX_QUICK_OPEN) {
    const soonest = entering.sort((a, b) => b.lockTs - a.lockTs)[0];
    throw new OpsError(429, `${MAX_QUICK_OPEN} quick tugs are already taking bets. Join one, or start yours in about ${Math.max(1, Math.ceil((soonest.lockTs - t) / 60))} minute(s).`, { join: String(soonest.id) });
  }
  const pair = await pairFor(duel);
  if (!pair) throw new OpsError(409, 'CoinGecko does not list enough priced coins for this match-up right now. Pick another.');
  const lockTs = now() + QUICK_ENTRY_S, id = quickId(lockTs, duel);
  try {
    await send(keeper, [await createMarketIx(keeper, { id, a: pair.a, b: pair.b, lockTs, endTs: lockTs + QUICK_S })]);
  } catch (e) {
    // Another request made the same market in the same second: that's the one to use.
    if (await getMarket(id)) return { id: String(id), created: false };
    throw e;
  }
  return { id: String(id), created: true };
}

// ---- faucet

const perIp = new Map<string, number[]>(), inFlight = new Set<string>();
const IP_LIMIT = 3, IP_WINDOW_MS = 3_600_000;

export async function fund(to: string, ip: string): Promise<{ usdc: string; sol: string; tx?: string; already?: boolean }> {
  if (!isAddress(to)) throw new OpsError(400, 'That is not a Solana address.');
  const faucet = await signer('FAUCET_SECRET_KEY');
  if (to === faucet.address) throw new OpsError(400, 'That is the faucet itself.');
  const [usdc, sol] = await Promise.all([usdcBalance(to as Address), solBalance(to as Address)]);
  if (usdc >= USDC && sol >= SOL_ENOUGH) return { usdc: String(usdc), sol: String(sol), already: true };

  const recent = (perIp.get(ip) ?? []).filter(t => Date.now() - t < IP_WINDOW_MS);
  if (recent.length >= IP_LIMIT) throw new OpsError(429, 'This network already got test money 3 times this hour. Try again later, or use faucet.circle.com.');
  if (inFlight.has(to)) throw new OpsError(409, 'Test money for this wallet is already on its way.');
  inFlight.add(to);
  try {
    const pot = await usdcBalance(faucet.address), amount = usdc >= USDC ? 0n : pot >= BIG_WHILE_ABOVE ? FAUCET_BIG : FAUCET_SMALL;
    if (amount > pot) throw new OpsError(503, 'The test-money faucet is empty. Get devnet USDC at faucet.circle.com and connect Phantom or Solflare.');
    const gift = sol >= SOL_ENOUGH ? 0n : SOL_GIFT;
    const ixs = [
      ...(gift ? [transferSolIx(faucet, to as Address, gift)] : []),
      ...(amount ? [await createAtaIx(faucet, to as Address), await transferUsdcIx(faucet, to as Address, amount)] : []),
    ];
    const tx = await send(faucet, ixs);
    perIp.set(ip, [...recent, Date.now()]);
    return { usdc: String(usdc + amount), sol: String(sol + gift), tx };
  } finally {
    inFlight.delete(to);
  }
}

export const duels = () => DUELS.map((d, i) => ({ i, a: d.a.label, b: d.b.label }));
