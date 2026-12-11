/** Creates a 1-hour demo market. Usage: npm run create-short -- [minutes until lock, default 15] [slot 4-9, default 4] */
import { loadKeypair } from './lib/chain.ts';
import { env } from './lib/env.ts';
import { makerDeps, now } from './keeper.ts';
import { ensureMarket, HOUR, marketId } from './market-maker.ts';

const minutes = Number(process.argv[2] ?? 15), slot = Number(process.argv[3] ?? 4);
if (!(minutes >= 2 && minutes <= 360) || ![4, 5, 6, 7, 8, 9].includes(slot)) throw new Error('usage: npm run create-short -- [minutes 2-360] [slot 4-9]');
const lock = now() + Math.round(minutes * 60), id = marketId(lock, slot);
console.log(id, await ensureMarket(makerDeps(await loadKeypair(env.keeperKeypair())), lock, HOUR, id));
process.exit(0);
