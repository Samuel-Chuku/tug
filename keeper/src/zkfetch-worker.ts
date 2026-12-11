/**
 * Runs one zkFetch in its own process. On failure Reclaim's native library prints the
 * whole request, CoinGecko key included, straight to stdout. So this process's output
 * is a pipe that only the parent reads, and the result travels over IPC.
 */
import { createRequire } from 'node:module';
import { env } from './lib/env.ts';
import { PRICE_REGEX } from './lib/tug.ts';

const { ReclaimClient } = createRequire(import.meta.url)('@reclaimprotocol/zk-fetch');
const [url, message] = process.argv.slice(2);
const tell = (m: object) => new Promise<void>(done => process.send!(m, () => done()));

// Each authorization request costs one unit of quota, retries included.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => {
  if (String(input?.url ?? input).includes('/fetch/authorizations')) await tell({ spent: 1 });
  return realFetch(input, init);
}) as typeof fetch;

try {
  const client = new ReclaimClient({ orgToken: env.reclaimToken() });
  const proof = await client.zkFetch(
    url,
    { method: 'GET', headers: { accept: 'application/json' }, context: { contextAddress: '0x' + '0'.repeat(40), contextMessage: message } },
    { headers: { 'x-cg-pro-api-key': env.coingeckoKey() }, responseMatches: [{ type: 'regex', value: PRICE_REGEX }], responseRedactions: [{ regex: PRICE_REGEX }] },
    1,
  );
  await tell({ proof });
  process.exit(0);
} catch (e) {
  await tell({ error: e instanceof Error ? e.message : String(e) });
  process.exit(1);
}
