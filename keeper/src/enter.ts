/** Enters a market from a local keypair, for seeding and testing. Usage: npm run enter -- <keypair path> <market id> <A|B> <USDC> */
import { getMarket, loadKeypair, send } from './lib/chain.ts';
import { createAtaIx, enterIx } from './lib/tug.ts';

const [path, id, side, usdc] = process.argv.slice(2);
if (!path || !/^\d+$/.test(id ?? '') || !['A', 'B'].includes(side) || !(Number(usdc) >= 1)) throw new Error('usage: npm run enter -- <keypair path> <market id> <A|B> <USDC, at least 1>');
const owner = await loadKeypair(path.replace(/^~/, process.env.HOME ?? '~')), m = await getMarket(BigInt(id));
if (!m) throw new Error(`market ${id} does not exist`);
console.log(await send(owner, [await createAtaIx(owner, owner.address), await enterIx(owner, m.address, side === 'A' ? 0 : 1, BigInt(Math.round(Number(usdc) * 1e6)))]));
process.exit(0);
