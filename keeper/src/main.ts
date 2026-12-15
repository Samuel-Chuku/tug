/** The keeper. One loop: every 30 s, look at the chain and do whatever each market needs. */
import type { KeyPairSigner } from '@solana/kit';
import { getPosition, loadKeypair, marketsIn, openMarkets, send, solBalance, usdcBalance } from './lib/chain.ts';
import { env } from './lib/env.ts';
import { alert, errorText, log, sleep } from './lib/log.ts';
import { getConfig, makerDeps, now, snapDeps } from './keeper.ts';
import { ensureMarket, slotToCreate } from './market-maker.ts';
import { makeSeeder } from './seeder.ts';
import { makeSnapshotter } from './snapshotter.ts';
import { claimIx, createAtaIx, enterIx, isQuick, refundIx, STATE } from './lib/tug.ts';

const keeper = await loadKeypair(env.keeperKeypair());
let config = await getConfig();
if (config.keeper !== keeper.address) throw new Error('KEEPER_KEYPAIR_PATH is not the keeper in the program config');
const advance = makeSnapshotter(snapDeps(keeper, () => config.attestors, () => config.treasury));
const seedPaths = env.seedKeypairs();
const seeds = seedPaths && ([await loadKeypair(seedPaths[0]), await loadKeypair(seedPaths[1])] as [KeyPairSigner, KeyPairSigner]);
const extras = seeds ? await Promise.all(env.extraSeedKeypairs().map(loadKeypair)) : [];
if (seeds && new Set([keeper, ...seeds, ...extras].map(w => w.address)).size !== 3 + extras.length) throw new Error('the keeper and every seed wallet must be different');
const seeder = seeds ? makeSeeder({
  now, alert, wallets: seeds, extras, amount: 5_000_000n, quickAmount: 2_000_000n, minStake: () => BigInt(config.params.min),
  position: (m, w) => getPosition(m.address, w.address), balance: w => usdcBalance(w.address), sol: w => solBalance(w.address),
  bet: async (m, w, side, amount) => send(w, [await enterIx(w, m.address, side, amount)]),
  collect: async (m, w, kind) => send(w, [await createAtaIx(w, w.address), await (kind === 'claim' ? claimIx : refundIx)(w, m.address)]),
  finished: async () => [...(await marketsIn(STATE.settled)), ...(await marketsIn(STATE.voided))],
}) : undefined;
const maker = makerDeps(keeper), lockHours = env.lockHours();
let makerNext = 0, makerFails = 0, beat = 0, failures = 0;

async function tick(): Promise<boolean> {
  config = await getConfig();
  const markets = await openMarkets();
  // Snapshots have a deadline, so they go before creating the next market.
  for (const m of markets.sort((a, b) => a.lockTs - b.lockTs)) await advance(m, config);

  const lock = slotToCreate(now(), lockHours);
  if (lock && !config.paused && now() >= makerNext) {
    try {
      if ((await ensureMarket(maker, lock)) === 'exists') makerNext = Math.min(lock, now() + 600);
      makerFails = 0;
    } catch (e) {
      makerNext = now() + Math.min(600, 60 * 2 ** makerFails++);
      await alert(`Couldn't create the market for ${new Date(lock * 1000).toISOString().slice(0, 16)}Z (${errorText(e)}).`);
    }
  }
  if (seeder) {
    for (const m of markets) await seeder.seed(m);
    await seeder.collect();
  }
  if (now() - beat >= 600) { beat = now(); log('heartbeat', { openMarkets: markets.length }); await watchFunds(); }
  return markets.some(isQuick);
}

/** Warns, at most every 6 hours per wallet, when the keeper or the judge faucet runs low (design doc §4.5). */
const warned = new Map<string, number>();
async function watchFunds(): Promise<void> {
  const checks: [string, string, bigint, bigint][] = [['keeper', keeper.address, 1_000_000_000n, -1n]];
  const faucet = env.faucetAddress();
  if (faucet) checks.push(['judge faucet', faucet, 200_000_000n, 50_000_000n]);
  for (const [name, addr, minSol, minUsdc] of checks) {
    try {
      const [sol, usdc] = [await solBalance(addr as any), minUsdc >= 0n ? await usdcBalance(addr as any) : 0n];
      const low = sol < minSol ? `${Number(sol) / 1e9} SOL` : minUsdc >= 0n && usdc < minUsdc ? `${Number(usdc) / 1e6} USDC` : undefined;
      if (low && now() - (warned.get(addr) ?? 0) >= 6 * 3_600) { warned.set(addr, now()); await alert(`The ${name} wallet ${addr} is down to ${low}. Top it up from the deployer.`); }
    } catch (e) {
      log('funds_check_failed', { wallet: name, error: errorText(e) });
    }
  }
}

log('start', { keeper: keeper.address, lockHours, starterBets: !!seeder });
let running = true;
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { running = false; });
do {
  let fast = false;
  try {
    fast = await tick();
    failures = 0;
  } catch (e) {
    log('tick_failed', { error: errorText(e) });
    if (++failures === 5) await alert(`The keeper has failed 5 times in a row (${errorText(e)}).`);
  }
  if (process.argv.includes('--once')) break;
  // Quick tugs have 2-minute entry windows and 4-minute proof windows, so look every 5 s while one is open.
  for (let i = 0; running && i < (fast ? 5 : 30); i++) await sleep(1_000);
} while (running);
log('stop');
process.exit(0);
