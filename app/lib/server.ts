/** Server only: chain reads and CoinGecko prices. Both keys stay here. Components may import its types, never its code. */
import { Buffer } from 'buffer';
import { PublicKey } from '@solana/web3.js';
import { bufferPda, configPda, decodeConfig, decodeMarket, decodePosition, isQuick, marketPda, positionPda, PROGRAM, snapshotEvent, type Config, type Market, type Position } from './tug.ts';

const PUBLIC_RPC = 'https://api.devnet.solana.com';
/** The wallets that place the team's starter bets (keeper/src/seeder.ts). Public addresses. */
const SEEDS = [
  '64VDr3jAbsLeZQjQ4DrcjAkuK1gtf7CvcNkh9cy6ziro', 'CoBNH9mRksn2zom8DRF29UDcHXdHmvemgXVK3Uzw1bpY', '2aYy52q5B9pGr1uHgYaH9oBq4kBqNo53w13RNdd7WS2s',
  'KF5fwUUxxsdMctXYzVpGvaQBrXvzDHbewzbdKc8uiUu', '2Zq2NzCfUdMt2BpR4R1XyQ9cfwWR4EvwDW2K97qSj4yv', '2mgsD3D52mDRKwpT2iEwXxHrKWtpYqGxREta21ccbZXF',
].map(k => new PublicKey(k));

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
  const all: Market[] = rows.map((r: any) => decodeMarket(r.pubkey, bytes(r.account))).sort((x: Market, y: Market) => y.lockTs - x.lockTs);
  // Quick tugs (5 minutes) would crowd out the scheduled markets, so each gets its own limit.
  const ms = [...all.filter(m => !isQuick(m)).slice(0, 60), ...all.filter(m => isQuick(m)).slice(0, 20)];
  // The team's starter bets, so the pool bar can show them apart (disclosed in the app and README).
  const keys = ms.flatMap(m => SEEDS.map(s => positionPda(new PublicKey(m.address), s).toBase58()));
  for (let i = 0; i < keys.length; i += 100) {
    const { value } = await rpc('getMultipleAccounts', keys.slice(i, i + 100), { encoding: 'base64', commitment: 'confirmed' });
    value.forEach((v: any, j: number) => {
      if (!v) return;
      const m = ms[Math.floor((i + j) / SEEDS.length)], p = decodePosition(m.id, bytes(v)), k = p.side === 0 ? 'seedA' : 'seedB';
      m[k] = String(BigInt(m[k] ?? 0) + BigInt(p.amount));
    });
  }
  return ms;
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
export type Settlement = { kind: 'settle' | 'void'; tx: string };
const settleCache = new Map<string, Settlement>();

/** The transaction that settled or voided this market. It never changes once found. */
export async function getSettlement(m: Market): Promise<Settlement | undefined> {
  if (m.state === 0) return undefined;
  const hit = settleCache.get(m.id);
  if (hit) return hit;
  let before: string | undefined;
  for (let page = 0; page < 4; page++) {
    const sigs: any[] = await rpc('getSignaturesForAddress', m.address, { limit: 50, before, commitment: 'confirmed' });
    for (const s of sigs.filter(x => !x.err)) {
      const logs: string[] = (await rpc('getTransaction', s.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }))?.meta?.logMessages ?? [];
      const kind = logs.includes('Program log: Instruction: Settle') ? 'settle' : logs.includes('Program log: Instruction: VoidIfStale') ? 'void' : undefined;
      if (kind) { const found: Settlement = { kind, tx: s.signature }; settleCache.set(m.id, found); return found; }
      if (logs.some(l => /Instruction: (Enter|CreateMarket)/.test(l))) return undefined; // older than any settlement
    }
    if (sigs.length < 50) return undefined;
    before = sigs.at(-1).signature;
  }
  return undefined;
}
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

// ---- race chart (design doc §8.1)

export type { Race } from './race.ts';
const raceCache = new Map<string, { race: import('./race.ts').Race; at: number }>();

async function coinChart(id: string, from: number, to: number): Promise<[number, number][]> {
  const r = await fetch(`https://pro-api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart/range?vs_currency=usd&from=${from}&to=${to}&precision=full`, { cache: 'no-store', headers: { 'x-cg-pro-api-key': process.env.COINGECKO_API_KEY ?? '', accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
  if (!r.ok) throw new Error(`CoinGecko answered ${r.status}`);
  const j: any = await r.json();
  return (j.prices ?? []).map(([ms, p]: [number, number]) => [Math.floor(ms / 1000), p] as [number, number]).filter(([, p]: [number, number]) => p > 0);
}

/** The proven starting prices, in USD: from the account while live, from the opening proof once the program has cleared them. */
async function startPrices(m: Market): Promise<number[] | undefined> {
  if (m.openPrices.every(p => p !== '0')) return m.openPrices.map(p => Number(p) / 1e18);
  const { Connection } = await import('@solana/web3.js'), { findSnapshot, pricesIn, parseE18 } = await import('./verify.ts');
  const snap = await findSnapshot(new Connection(process.env.SOLANA_RPC_URL || PUBLIC_RPC, 'confirmed'), m, 0);
  if (!snap) return undefined;
  const prices = pricesIn(snap.claim);
  return [...m.a.ids, ...m.b.ids].map(id => Number(parseE18(prices.get(id) ?? '0')) / 1e18);
}

/** The proven final prices, from the closing proof. */
async function closePrices(m: Market): Promise<number[] | undefined> {
  const { Connection } = await import('@solana/web3.js'), { findSnapshot, pricesIn, parseE18 } = await import('./verify.ts');
  const snap = await findSnapshot(new Connection(process.env.SOLANA_RPC_URL || PUBLIC_RPC, 'confirmed'), m, 1).catch(() => undefined);
  if (!snap) return undefined;
  const prices = pricesIn(snap.claim);
  return [...m.a.ids, ...m.b.ids].map(id => Number(parseE18(prices.get(id) ?? '0')) / 1e18);
}

/** Each basket's return every 5 minutes. Settled markets never change; live ones are rebuilt at most every 5 minutes. */
export async function getRace(m: Market): Promise<{ race: import('./race.ts').Race; immutable: boolean }> {
  const { buildRace, pinFinal } = await import('./race.ts');
  const done = m.state !== 0, hit = raceCache.get(m.id), now = Math.floor(Date.now() / 1000);
  if (hit && (done || now - hit.at < 300)) return { race: hit.race, immutable: done };
  const base = { points: [], end: m.endTs, lock: m.lockTs, at: now };
  if (!m.openTs) return { race: base, immutable: false };
  const start = await startPrices(m);
  if (!start || start.some(p => !(p > 0))) return { race: base, immutable: false };
  const finalPrices = done && m.closeTs ? await closePrices(m) : undefined;
  const ids = [...m.a.ids, ...m.b.ids], to = Math.min(now, m.closeTs || m.endTs), charts: Record<string, [number, number][]> = {};
  for (let i = 0; i < ids.length; i += 5) {
    const got = await Promise.allSettled(ids.slice(i, i + 5).map(id => coinChart(id, m.openTs - 600, to + 600)));
    got.forEach((g, k) => { charts[ids[i + k]] = g.status === 'fulfilled' ? g.value : []; });
  }
  if (Object.values(charts).every(c => !c.length)) throw new Error('CoinGecko returned no charts');
  let points = buildRace(m.a, m.b, start, charts, m.openTs, to);
  const final = m.closeTs ? { t: m.closeTs, a: Number(m.rA) / 1e18, b: Number(m.rB) / 1e18 } : undefined;
  if (final) points = pinFinal(points, final);
  const change: Record<string, number> = {};
  ids.forEach((id, i) => { const last = finalPrices?.[i] ?? charts[id].filter(([t]) => t <= to).at(-1)?.[1]; if (last) change[id] = last / start[i] - 1; });
  const race = { points, start: m.openTs, end: m.endTs, lock: m.lockTs, final, at: now, change, proven: !!finalPrices };
  if (raceCache.size > 100) raceCache.clear();
  // A settled market is cached for good only if every coin answered.
  if (!done || Object.values(charts).every(c => c.length)) raceCache.set(m.id, { race, at: now });
  return { race, immutable: done && Object.values(charts).every(c => c.length) };
}

// ---- bets on one market (Samuel, 12 Dec)

const betCache = new Map<string, { bets: import('./bets.ts').Bet[]; at: number }>();

/** Every bet on a market, newest first, from its transaction history. Settled markets are cached for good. */
export async function getBets(m: Market): Promise<import('./bets.ts').Bet[]> {
  const hit = betCache.get(m.id), now = Date.now();
  // Settled: never changes. Taking bets: 30 s. Locked but running: no new bets, so 5 min.
  const fresh = m.state !== 0 ? Infinity : now / 1000 < m.lockTs ? 30_000 : 300_000;
  if (hit && now - hit.at < fresh) return hit.bets;
  const { VersionedTransaction } = await import('@solana/web3.js'), { entersIn } = await import('./bets.ts');
  const team = new Set(SEEDS.map(s => s.toBase58())), bets: import('./bets.ts').Bet[] = [];
  let before: string | undefined;
  const sigs: any[] = [];
  for (let page = 0; page < 4; page++) {
    const got: any[] = await rpc('getSignaturesForAddress', m.address, { limit: 100, before, commitment: 'confirmed' });
    sigs.push(...got.filter(x => !x.err));
    if (got.length < 100) break;
    before = got.at(-1).signature;
  }
  for (let i = 0; i < sigs.length; i += 5) {
    const txs = await Promise.all(sigs.slice(i, i + 5).map(s => rpc('getTransaction', s.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0, encoding: 'base64' })));
    txs.forEach((t, k) => {
      if (!t) return;
      const msg = VersionedTransaction.deserialize(Buffer.from(t.transaction[0], 'base64')).message, keys = msg.staticAccountKeys.map(x => x.toBase58());
      const ixs = msg.compiledInstructions.map(c => ({ program: keys[c.programIdIndex], accounts: c.accountKeyIndexes.map(n => keys[n]), data: c.data }));
      for (const e of entersIn(ixs, m.address)) bets.push({ owner: e.owner, side: e.side, amount: String(e.amount), ts: t.blockTime ?? sigs[i + k].blockTime ?? 0, tx: sigs[i + k].signature, team: team.has(e.owner) });
    });
  }
  bets.sort((x, y) => y.ts - x.ts);
  if (betCache.size > 100) betCache.clear();
  betCache.set(m.id, { bets, at: now });
  return bets;
}

/** One wallet's individual bets, newest first, on every market it has a position in. */
export async function getMyBets(owner: PublicKey): Promise<(import('./bets.ts').Bet & { marketId: string })[]> {
  const positions = await getPositions(owner), ms = await getMarkets(), me = owner.toBase58(), out: (import('./bets.ts').Bet & { marketId: string })[] = [];
  const mine = ms.filter(m => positions.some(p => p.marketId === m.id));
  for (let i = 0; i < mine.length; i += 3) {
    const got = await Promise.all(mine.slice(i, i + 3).map(async m => (await getBets(m)).filter(b => b.owner === me).map(b => ({ ...b, marketId: m.id }))));
    out.push(...got.flat());
  }
  return out.sort((x, y) => y.ts - x.ts);
}

// ---- every accepted proof, for /proofs

export type ProofList = { snapshots: Record<string, Snapshot[]>; settlements: Record<string, Settlement> };
let proofList: { at: number; value: ProofList } | undefined;

/** Every snapshot the program accepted, by market id. Markets are read 4 at a time, at most 200. Each lookup is cached forever once found. */
export async function getProofs(): Promise<ProofList> {
  if (proofList && Date.now() - proofList.at < 60_000) return proofList.value;
  const ms = (await getMarkets()).filter(m => m.openTs || m.closeTs).slice(0, 200), out: ProofList = { snapshots: {}, settlements: {} };
  for (let i = 0; i < ms.length; i += 4) {
    await Promise.all(ms.slice(i, i + 4).map(async m => {
      const [s, settled] = await Promise.all([getSnapshots(m), getSettlement(m)]);
      out.snapshots[m.id] = s;
      if (settled) out.settlements[m.id] = settled;
    }));
  }
  proofList = { at: Date.now(), value: out };
  return out;
}
