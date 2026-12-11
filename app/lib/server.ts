/** Server only: chain reads and CoinGecko prices. Both keys stay here. Components may import its types, never its code. */
import { Buffer } from 'buffer';
import { PublicKey } from '@solana/web3.js';
import { bufferPda, configPda, decodeConfig, decodeMarket, decodePosition, marketPda, positionPda, PROGRAM, snapshotEvent, type Config, type Market, type Position } from './tug.ts';

const PUBLIC_RPC = 'https://api.devnet.solana.com';

async function rpc(method: string, ...params: unknown[]): Promise<any> {
  let last: unknown;
  for (const url of [process.env.SOLANA_RPC_URL || PUBLIC_RPC, PUBLIC_RPC]) {
    try {
      const r = await fetch(url, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(10_000) });
      const j: any = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } catch (e) {
      last = e;
    }
  }
  console.error(`rpc ${method} failed`, last instanceof Error ? last.name : ''); // never the URL: it holds a key
  throw new Error('Solana devnet is not answering');
}

/** Keeps a value for `ms`, shares one request between callers, and serves the old value if a refresh fails. */
function cached<T>(ms: number, load: () => Promise<T>, staleOk: boolean): () => Promise<{ value: T; at: number }> {
  let hit: { value: T; at: number } | undefined, pending: Promise<{ value: T; at: number }> | undefined;
  return async () => {
    if (hit && Date.now() - hit.at < ms) return hit;
    pending ??= load().then(value => (hit = { value, at: Date.now() })).finally(() => { pending = undefined; });
    try {
      return await pending;
    } catch (e) {
      if (hit && staleOk) return hit;
      throw e;
    }
  };
}

const bytes = (a: any): Uint8Array => new Uint8Array(Buffer.from(a.data[0], 'base64'));

const loadMarkets = cached(5_000, async (): Promise<Market[]> => {
  const { default: bs58 } = await import('./base58.ts');
  const { DISC } = await import('./tug.ts');
  const rows = await rpc('getProgramAccounts', PROGRAM.toBase58(), { encoding: 'base64', commitment: 'confirmed', filters: [{ memcmp: { offset: 0, bytes: bs58(Uint8Array.from(DISC['account:Market'])) } }] });
  return rows.map((r: any) => decodeMarket(r.pubkey, bytes(r.account))).sort((x: Market, y: Market) => y.lockTs - x.lockTs).slice(0, 60);
}, true);
const loadConfig = cached(60_000, async (): Promise<Config> => decodeConfig(bytes((await rpc('getAccountInfo', configPda().toBase58(), { encoding: 'base64', commitment: 'confirmed' })).value)), true);

export const getMarkets = async (): Promise<Market[]> => (await loadMarkets()).value;
export const getConfig = async (): Promise<Config> => (await loadConfig()).value;

export async function getMarket(id: string): Promise<Market | undefined> {
  const listed = (await getMarkets()).find(m => m.id === id);
  if (listed) return listed;
  const a = marketPda(BigInt(id)).toBase58(), v = (await rpc('getAccountInfo', a, { encoding: 'base64', commitment: 'confirmed' })).value;
  return v ? decodeMarket(a, bytes(v)) : undefined;
}

/** Positions are money, so this is never cached and never stale. */
export async function getPositions(owner: PublicKey): Promise<Position[]> {
  const ms = await getMarkets();
  if (!ms.length) return [];
  const keys = ms.map(m => positionPda(new PublicKey(m.address), owner).toBase58());
  const { value } = await rpc('getMultipleAccounts', keys, { encoding: 'base64', commitment: 'confirmed' });
  return value.flatMap((v: any, i: number) => (v ? [decodePosition(ms[i].id, bytes(v))] : []));
}

export type Coin = { id: string; name: string; symbol: string; image: string; usd: number };
export type Prices = { coins: Record<string, Coin>; at: number; stale: boolean };
const priceCache = new Map<string, ReturnType<typeof cached<Record<string, Coin>>>>();

/** Display prices for one market's coins. Settlement never uses these. */
export async function getPrices(m: Market): Promise<Prices> {
  if (!priceCache.has(m.id)) {
    if (priceCache.size > 50) priceCache.clear();
    const ids = [...m.a.ids, ...m.b.ids].join(',');
    priceCache.set(m.id, cached(60_000, async () => {
      const r = await fetch(`https://pro-api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&per_page=20&precision=full`, { cache: 'no-store', headers: { 'x-cg-pro-api-key': process.env.COINGECKO_API_KEY ?? '', accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
      if (!r.ok) throw new Error(`CoinGecko answered ${r.status}`);
      const rows: any[] = await r.json();
      return Object.fromEntries(rows.map(c => [c.id, { id: c.id, name: c.name, symbol: String(c.symbol).toUpperCase(), image: c.image, usd: c.current_price }]));
    }, true));
  }
  const { value, at } = await priceCache.get(m.id)!();
  return { coins: value, at, stale: Date.now() - at > 90_000 };
}

export type Snapshot = { kind: 'open' | 'close'; ts: number; attestor: string; tx: string };
const snapshotCache = new Map<string, Snapshot>();

/** The transactions that recorded this market's proven prices. They never change once found. */
export async function getSnapshots(m: Market): Promise<Snapshot[]> {
  const one = async (kind: 0 | 1): Promise<Snapshot[]> => {
    const ts = kind ? m.closeTs : m.openTs, key = `${m.id}-${kind}-${ts}`;
    if (!ts) return [];
    const hit = snapshotCache.get(key);
    if (hit) return [hit];
    const buffer = bufferPda(new PublicKey(m.address), new PublicKey(kind ? m.closeSubmitter : m.openSubmitter), kind);
    const sigs: any[] = await rpc('getSignaturesForAddress', buffer.toBase58(), { limit: 20, commitment: 'confirmed' });
    for (const s of sigs.filter(x => !x.err)) {
      const t = await rpc('getTransaction', s.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
      const e = snapshotEvent(t?.meta?.logMessages ?? [], m.address, kind);
      if (e?.ts !== ts) continue;
      const found: Snapshot = { kind: kind ? 'close' : 'open', ts, attestor: e.attestor, tx: s.signature };
      snapshotCache.set(key, found);
      return [found];
    }
    return [];
  };
  return [...(await one(0)), ...(await one(1))];
}

// ---- small guards for public routes

const seen = new Map<string, { n: number; reset: number }>();
/** 30 requests a minute per address, per server instance. */
export function limited(req: Request): boolean {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local', now = Date.now(), s = seen.get(ip);
  if (seen.size > 5_000) seen.clear();
  if (!s || now > s.reset) { seen.set(ip, { n: 1, reset: now + 60_000 }); return false; }
  return ++s.n > 30;
}
/** A market id is a u64. */
export const validId = (s: string | null): s is string => !!s && /^\d{1,20}$/.test(s) && BigInt(s) < 2n ** 64n;
export const problem = (status: number, error: string) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });
