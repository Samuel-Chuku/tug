/** Turns 1-hour demo markets on or off. Changes nothing else. Usage: npm run set-short -- <admin keypair path> on|off */
import { getConfig, loadKeypair, send } from './lib/chain.ts';
import { setParamsIx } from './lib/tug.ts';

const [path, want] = process.argv.slice(2);
if (!path || !['on', 'off'].includes(want)) throw new Error('usage: npm run set-short -- <admin keypair path> on|off');
const admin = await loadKeypair(path.replace(/^~/, process.env.HOME ?? '~')), before = await getConfig();
if (before.admin !== admin.address) throw new Error('that keypair is not the program admin');
const short = want === 'on';
if (before.params.short === short) console.log(`1-hour markets are already ${want}`);
else {
  console.log('tx', await send(admin, [await setParamsIx(admin, { ...before.params, short })]));
  const after = await getConfig();
  if (after.params.short !== short || JSON.stringify({ ...after.params, short: 0 }) !== JSON.stringify({ ...before.params, short: 0 })) throw new Error('config did not change as expected: check it on Solscan');
  console.log(`1-hour markets are now ${want}; every other setting is unchanged`);
}
process.exit(0);
