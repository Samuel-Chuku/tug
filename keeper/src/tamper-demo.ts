/**
 * Shows, on devnet, that the program refuses a forged price. The keeper also does this by itself once per market.
 * Usage: npm run tamper-demo -- <open market id> <path to that market's accepted open proof JSON>
 */
import fs from 'node:fs';
import { getMarket, loadKeypair } from './lib/chain.ts';
import { env } from './lib/env.ts';
import { refuseForgery } from './lib/forgery.ts';
import { STATE } from './lib/tug.ts';

const [id, file] = process.argv.slice(2);
if (!/^\d+$/.test(id ?? '') || !file) throw new Error('usage: npm run tamper-demo -- <market id> <open proof JSON>');
const m = await getMarket(BigInt(id));
if (!m || m.state !== STATE.open) throw new Error(`market #${id} must exist and still be open`);
const r = await refuseForgery(await loadKeypair(env.keeperKeypair()), m, JSON.parse(fs.readFileSync(file, 'utf8')));
console.log(`Forged copy: ${r.coin} $${r.before} -> $${r.after}\nRefused by the program: https://solscan.io/tx/${r.sig}?cluster=devnet`);
process.exit(0);
