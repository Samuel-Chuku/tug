/** One-time setup after a deploy. Usage: npm run init-config -- <admin keypair path> [treasury address] */
import { address } from '@solana/kit';
import { exists, getConfig, loadKeypair, send } from './lib/chain.ts';
import { env } from './lib/env.ts';
import { configPda, createAtaIx, initConfigIx } from './lib/tug.ts';

const [path, treasuryArg] = process.argv.slice(2);
if (!path) throw new Error('usage: npm run init-config -- <admin keypair path> [treasury address]');
const admin = await loadKeypair(path.replace(/^~/, process.env.HOME ?? '~')), keeper = await loadKeypair(env.keeperKeypair());
const treasury = treasuryArg ? address(treasuryArg) : admin.address;

if (await exists(await configPda())) console.log('config already exists');
else {
  const r = await fetch('https://build.reclaimprotocol.org/.well-known/jwks.json', { signal: AbortSignal.timeout(10_000) });
  const attestors: string[] = ((await r.json()) as any)['x-reclaim-attestors'];
  if (!r.ok || !attestors?.length || !attestors.every(a => /^0x[0-9a-f]{40}$/i.test(a))) throw new Error('Reclaim did not return a valid attestor list');
  console.log('attestors', attestors);
  const params = { feeBps: 200, reward: 250_000, tolerance: 900, grace: 7_200, min: 1_000_000, max: 1_000_000_000, short: true };
  console.log('config tx', await send(admin, [await initConfigIx(admin, { keeper: keeper.address, treasury, attestors, params })]));
}
console.log('token accounts tx', await send(admin, [await createAtaIx(admin, treasury), await createAtaIx(admin, keeper.address)]));
console.log(await getConfig());
process.exit(0);
