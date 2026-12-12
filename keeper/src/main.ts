/** The keeper. One loop: every 30 s, look at the chain and do whatever each market needs. */
import type { KeyPairSigner } from '@solana/kit';
import { getPosition, loadKeypair, marketsIn, openMarkets, send, solBalance, usdcBalance } from './lib/chain.ts';
import { env } from './lib/env.ts';
import { alert, errorText, log, sleep } from './lib/log.ts';
import { getConfig, makerDeps, now, snapDeps } from './keeper.ts';
import { ensureMarket, slotToCreate } from './market-maker.ts';
import { makeSeeder } from './seeder.ts';
import { makeSnapshotter } from './snapshotter.ts';
import { claimIx, createAtaIx, enterIx, refundIx, STATE } from './lib/tug.ts';

const keeper = await loadKeypair(env.keeperKeypair());
let config = await getConfig();
if (config.keeper !== keeper.address) throw new Error('KEEPER_KEYPAIR_PATH is not the keeper in the program config');
const advance = makeSnapshotter(snapDeps(keeper, () => config.attestors, () => config.treasury));
const seedPaths = env.seedKeypairs();
const seeds = seedPaths && ([await loadKeypair(seedPaths[0]), await loadKeypair(seedPaths[1])] as [KeyPairSigner, KeyPairSigner]);
if (seeds && new Set([keeper, ...seeds].map(w => w.address)).size !== 3) throw new Error('the keeper and both seed wallets must be different');
const seeder = seeds ? makeSeeder({
  now, alert, wallets: seeds, amount: 5_000_000n, minStake: () => BigInt(config.params.min),
  position: (m, w) => getPosition(m.address, w.address), balance: w => usdcBalance(w.address), sol: w => solBalance(w.address),
  bet: async (m, w, side, amount) => send(w, [await enterIx(w, m.address, side, amount)]),
  collect: async (m, w, kind) => send(w, [await createAtaIx(w, w.address), await (kind === 'claim' ? claimIx : refundIx)(w, m.address)]),
  finished: async () => [...(await marketsIn(STATE.settled)), ...(await marketsIn(STATE.voided))],
}) : undefined;
const maker = makerDeps(keeper), lockHours = env.lockHours();
let makerNext = 0, makerFails = 0, beat = 0, failures = 0;

async function tick(): Promise<void> {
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
  if (now() - beat >= 600) { beat = now(); log('heartbeat', { openMarkets: markets.length }); }
}

log('start', { keeper: keeper.address, lockHours, starterBets: !!seeder });
let running = true;
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { running = false; });
do {
  try {
    await tick();
    failures = 0;
  } catch (e) {
    log('tick_failed', { error: errorText(e) });
    if (++failures === 5) await alert(`The keeper has failed 5 times in a row (${errorText(e)}).`);
  }
  if (process.argv.includes('--once')) break;
  for (let i = 0; running && i < 30; i++) await sleep(1_000);
} while (running);
log('stop');
process.exit(0);
