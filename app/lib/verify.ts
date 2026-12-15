/**
 * Rechecks a market from scratch, in the visitor's own browser. The same checks as
 * keeper/src/lib/verify.ts; a test runs both on the same markets and compares them.
 */
import { Buffer } from 'buffer';
import { PublicKey, type Connection } from '@solana/web3.js';
import { bufferPda, configPda, decodeConfig, decodeMarket, DISC, marketPda, PROGRAM, tolFor, windowText, type Market as AppMarket } from './tug.ts';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

const STATE = { open: 0, settled: 1, voided: 2, closed: 3 } as const;
export type Claim = { provider: string; parameters: string; context: string; owner: string; timestampS: number; epoch: number; signature: string };
type Market = Omit<AppMarket, 'poolA' | 'poolB' | 'feePaid' | 'rA' | 'rB'> & Record<'poolA' | 'poolB' | 'feePaid' | 'rA' | 'rB', bigint>;
const numbers = (m: AppMarket): Market => ({ ...m, poolA: BigInt(m.poolA), poolB: BigInt(m.poolB), feePaid: BigInt(m.feePaid), rA: BigInt(m.rA), rB: BigInt(m.rB) });

const PRICE_REGEX = '(?<body>\\{.*\\})';
/** The exact CoinGecko request a market with these coins is bound to. */
export const priceParameters = (ids: string[]): string => JSON.stringify({
  url: `https://pro-api.coingecko.com/api/v3/simple/price?ids=${[...ids].sort().join(',')}&vs_currencies=usd&precision=full`, method: 'GET', headers: { accept: 'application/json' },
  responseMatches: [{ value: PRICE_REGEX, type: 'regex' }], responseRedactions: [{ regex: PRICE_REGEX }],
});

export type Snapshot = { claim: Claim; submittedAt: number; tx: string };
export type Check = { ok: boolean; name: string; detail?: string };

/** The checks in the three groups people read them in: starting prices, final prices, the result. Labels lose their "Start: " or "End: ". */
export function groupChecks(checks: Check[]): { title: string; checks: Check[] }[] {
  const groups = [{ title: 'Starting prices', prefix: 'Start: ' }, { title: 'Final prices', prefix: 'End: ' }];
  const rest = checks.filter(c => !groups.some(g => c.name.startsWith(g.prefix)));
  return [
    ...groups.map(g => ({ title: g.title, checks: checks.filter(c => c.name.startsWith(g.prefix)).map(c => ({ ...c, name: c.name.slice(g.prefix.length) })) })),
    { title: 'Result', checks: rest },
  ].filter(g => g.checks.length);
}
export type Input = {
  market: AppMarket; toleranceS: number; onChainAttestors: string[];
  /** Reclaim's own published list. Undefined if it couldn't be fetched. */
  reclaimAttestors?: string[];
  open?: Snapshot; close?: Snapshot;
};
export type Report = { checks: Check[]; prices: { id: string; open?: string; close?: string }[]; rA?: bigint; rB?: bigint };

const ONE = 10n ** 18n, ONE_BP = 10n ** 14n;
const keccak = (s: string | Uint8Array) => keccak_256(typeof s === 'string' ? new TextEncoder().encode(s) : s);
const toHex = (b: Uint8Array) => '0x' + Buffer.from(b).toString('hex');

/** The address that signed a claim, lowercase. Throws if the signature can't be recovered. */
export function recoverSigner(c: Claim): string {
  const id = toHex(keccak(`${c.provider}\n${c.parameters}\n${c.context}`));
  const text = [id, c.owner, c.timestampS, c.epoch].join('\n');
  const digest = keccak(`\x19Ethereum Signed Message:\n${Buffer.byteLength(text)}${text}`);
  const sig = Buffer.from(c.signature.replace(/^0x/, ''), 'hex');
  const v = sig[64] >= 27 ? sig[64] - 27 : sig[64];
  const point = secp256k1.Signature.fromBytes(new Uint8Array(sig.subarray(0, 64)), 'compact').addRecoveryBit(v).recoverPublicKey(digest);
  return toHex(keccak(point.toBytes(false).slice(1)).slice(12));
}

/** Decimal or exponent text to an 18-decimal integer, rounded down, with no floating point. */
export function parseE18(text: string): bigint {
  const m = text.match(/^(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,2}))?$/);
  if (!m || !(m[1] + (m[2] ?? ''))) throw new Error(`not a price: ${text}`);
  const digits = BigInt(m[1] + (m[2] ?? '')), shift = 18 + Number(m[3] ?? 0) - (m[2]?.length ?? 0);
  return shift >= 0 ? digits * 10n ** BigInt(shift) : digits / 10n ** BigInt(-shift);
}

/** Prices as the exact text CoinGecko sent. JSON.parse alone would round them. */
export function pricesIn(c: Claim): Map<string, string> {
  const body: string = JSON.parse(c.context).extractedParameters.body;
  JSON.parse(body);
  return new Map([...body.matchAll(/"([a-z0-9-]+)":\{"usd":([^{}]+)\}/g)].map(m => [m[1], m[2]]));
}

const basketReturn = (ids: string[], weights: number[], open: Map<string, string>, close: Map<string, string>): bigint =>
  ids.reduce((sum, id, i) => sum + BigInt(weights[i]) * ((parseE18(close.get(id)!) * ONE) / parseE18(open.get(id)!)), 0n) / 10_000n - ONE;

export const percent = (r: bigint): string => {
  const n = Number(r) / 1e16;
  return `${n >= 0 ? '+' : ''}${n.toFixed(4)}%`;
};

export function verifyMarket(x: Input): Report {
  const m = numbers(x.market), checks: Check[] = [], ids = [...m.a.ids, ...m.b.ids];
  const check = (ok: boolean, name: string, detail?: string) => { checks.push({ ok, name, detail }); return ok; };
  const attempt = (name: string, f: () => void) => { try { f(); } catch (e) { check(false, name, e instanceof Error ? e.message : String(e)); } };

  const read: Record<'open' | 'close', Map<string, string> | undefined> = { open: undefined, close: undefined };
  const snapshot = (which: 'open' | 'close', label: string, boundary: number, recorded: number) => {
    const s = x[which];
    if (!recorded && !s) return;
    if (!s) return void check(false, `${label}: proof found on Solana`);
    if (!recorded) return void check(false, `${label}: recorded by the market`);
    const c = s.claim;
    check(c.timestampS === recorded, `${label}: this is the proof the market recorded`);
    attempt(`${label}: signed by a Reclaim attestor`, () => {
      const who = recoverSigner(c);
      check(x.onChainAttestors.includes(who), `${label}: signed by an attestor the program trusts`, who);
      if (x.reclaimAttestors) check(x.reclaimAttestors.includes(who), `${label}: that attestor is on Reclaim's published list`);
    });
    check(c.parameters === priceParameters(ids), `${label}: the request was CoinGecko's price API, for exactly these 20 coins`);
    check(c.provider === 'http' && toHex(keccak(c.parameters)) === '0x' + m.paramsHash, `${label}: that request was fixed when the market was created`);
    const win = tolFor(x.market, x.toleranceS), inside = (t: number) => t >= boundary && t <= boundary + win;
    check(inside(c.timestampS), `${label}: prices proven within ${windowText(win)} of the deadline`, `${c.timestampS - boundary} s after`);
    check(inside(s.submittedAt), `${label}: proof reached Solana within ${windowText(win)} of the deadline`, `${s.submittedAt - boundary} s after`);
    attempt(`${label}: all 20 prices present`, () => {
      const p = pricesIn(c);
      if (check(p.size === 20 && ids.every(id => p.has(id) && parseE18(p.get(id)!) > 0n), `${label}: all 20 prices present`)) read[which] = p;
    });
  };
  snapshot('open', 'Start', m.lockTs, m.openTs);
  snapshot('close', 'End', m.endTs, m.closeTs);

  const prices = ids.map(id => ({ id, open: read.open?.get(id), close: read.close?.get(id) }));
  let rA: bigint | undefined, rB: bigint | undefined;
  if (read.open && read.close) {
    rA = basketReturn(m.a.ids, m.a.weights, read.open, read.close);
    rB = basketReturn(m.b.ids, m.b.weights, read.open, read.close);
    check(rA === m.rA, `${m.a.label}: return matches the program's`, percent(rA));
    check(rB === m.rB, `${m.b.label}: return matches the program's`, percent(rB));
  }

  // The outcome this market should have had
  const gap = rA === undefined || rB === undefined ? undefined : rA > rB ? rA - rB : rB - rA;
  if (m.state === STATE.settled || (m.state === STATE.closed && m.winner !== 255)) {
    check(gap !== undefined && gap >= ONE_BP && m.poolA > 0n && m.poolB > 0n, 'Settling was right: both sides had bets, and the gap was at least 0.01%');
    check(gap !== undefined && m.winner === (rA! > rB! ? 0 : 1), `Winner: ${m.winner === 0 ? m.a.label : m.b.label}`);
    check(m.feePaid <= ((m.poolA + m.poolB) * 500n) / 10_000n, "Fee is within the program's 5% limit");
  } else if (m.state === STATE.voided || m.state === STATE.closed) {
    const why = !m.openTs || !m.closeTs ? 'a price snapshot never arrived' : m.poolA === 0n || m.poolB === 0n ? 'one side had no bets' : gap !== undefined && gap < ONE_BP ? 'it was a tie' : undefined;
    check(!!why, 'Voiding was right', why);
  }
  return { checks, prices, rA, rB };
}

// ---- rebuilding the proofs from Solana transactions

const hex = (name: 'global:init_buffer' | 'global:write_buffer' | 'global:submit_snapshot') => Buffer.from(DISC[name]).toString('hex');
const INIT = hex('global:init_buffer'), WRITE = hex('global:write_buffer'), SUBMIT = hex('global:submit_snapshot');

export function decodeClaim(b: Buffer): Claim {
  let o = 0;
  const take = (n: number) => { if (o + n > b.length) throw new Error('claim is cut short'); const s = b.subarray(o, o + n); o += n; return s; };
  const num = () => take(4).readUInt32LE(), text = () => take(num()).toString();
  const provider = text(), parameters = text(), context = text(), owner = text(), timestampS = num(), epoch = num();
  const signature = '0x' + take(65).toString('hex');
  if (o !== b.length) throw new Error('claim has trailing bytes');
  return { provider, parameters, context, owner, timestampS, epoch, signature };
}

export type Call = { program: string; accounts: string[]; data: Buffer };
export type Tx = { sig: string; time: number; calls: Call[] };

/** Replays buffer writes in order. Each successful submit yields one proof. */
export function replay(txs: Tx[], buffer: string): Snapshot[] {
  let bytes = Buffer.alloc(0);
  const out: Snapshot[] = [];
  for (const tx of txs)
    for (const c of tx.calls) {
      if (c.program !== PROGRAM.toBase58() || !c.accounts.includes(buffer)) continue;
      const d = c.data.subarray(0, 8).toString('hex');
      if (d === INIT) bytes = Buffer.alloc(0);
      else if (d === WRITE) bytes = Buffer.concat([bytes, c.data.subarray(14, 14 + c.data.readUInt32LE(10))]);
      else if (d === SUBMIT) out.push({ claim: decodeClaim(bytes), submittedAt: tx.time, tx: tx.sig });
    }
  return out;
}


/** The proof a market recorded, rebuilt from its buffer's transaction history. */
export async function findSnapshot(c: Connection, m: AppMarket, kind: 0 | 1): Promise<Snapshot | undefined> {
  const recorded = kind ? m.closeTs : m.openTs;
  if (!recorded) return undefined;
  const buffer = bufferPda(new PublicKey(m.address), new PublicKey(kind ? m.closeSubmitter : m.openSubmitter), kind);
  const rows = (await c.getSignaturesForAddress(buffer, { limit: 100 }, 'confirmed')).filter(r => !r.err).reverse(), txs: Tx[] = [];
  for (const r of rows) {
    const t = await c.getTransaction(r.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    if (!t) throw new Error('Solana devnet no longer has one of the transactions');
    const keys = t.transaction.message.getAccountKeys({ accountKeysFromLookups: t.meta?.loadedAddresses });
    txs.push({ sig: r.signature, time: t.blockTime ?? 0, calls: t.transaction.message.compiledInstructions.map(i => ({ program: keys.get(i.programIdIndex)!.toBase58(), accounts: i.accountKeyIndexes.map(n => keys.get(n)!.toBase58()), data: Buffer.from(i.data) })) });
  }
  return replay(txs, buffer.toBase58()).find(s => s.claim.timestampS === recorded);
}

export async function reclaimList(): Promise<string[] | undefined> {
  try {
    const r = await fetch('https://build.reclaimprotocol.org/.well-known/jwks.json', { signal: AbortSignal.timeout(8_000) });
    return (await r.json())['x-reclaim-attestors'].map((a: string) => a.toLowerCase());
  } catch { return undefined; }
}

/** Reads everything straight from Solana and Reclaim, never from Tug's server. */
export async function verifyInBrowser(c: Connection, id: string): Promise<Report & { market: AppMarket; reclaimListed: boolean }> {
  const address = marketPda(BigInt(id));
  const [account, config] = await c.getMultipleAccountsInfo([address, configPda()], 'confirmed');
  if (!account || !config) throw new Error('Solana devnet has no such market');
  const market = decodeMarket(address.toBase58(), account.data), { toleranceS, attestors } = decodeConfig(config.data);
  const reclaimAttestors = await reclaimList(), open = await findSnapshot(c, market, 0), close = await findSnapshot(c, market, 1);
  return { market, reclaimListed: !!reclaimAttestors, ...verifyMarket({ market, toleranceS, onChainAttestors: attestors, reclaimAttestors, open, close }) };
}

/** One proof, decoded for the proof viewer: who signed it, what it asked CoinGecko, when, and the 20 prices it carries. */
export async function inspectProof(c: Connection, id: string, kind: 0 | 1) {
  const address = marketPda(BigInt(id));
  const [account, config] = await c.getMultipleAccountsInfo([address, configPda()], 'confirmed');
  if (!account || !config) throw new Error('Solana devnet has no such market');
  const market = decodeMarket(address.toBase58(), account.data), { toleranceS, attestors } = decodeConfig(config.data);
  const snap = await findSnapshot(c, market, kind);
  if (!snap) return { market, toleranceS: tolFor(market, toleranceS) };
  const signer = recoverSigner(snap.claim), reclaim = await reclaimList(), deadline = kind ? market.endTs : market.lockTs;
  let request: unknown, context: unknown;
  try { request = JSON.parse(snap.claim.parameters); } catch { request = snap.claim.parameters; }
  try { context = JSON.parse(snap.claim.context); } catch { context = snap.claim.context; }
  return {
    market, toleranceS: tolFor(market, toleranceS), snap, signer, deadline,
    trusted: attestors.includes(signer), onReclaim: reclaim ? reclaim.includes(signer) : undefined,
    request, context, requestHash: toHex(keccak(snap.claim.parameters)), hashMatches: toHex(keccak(snap.claim.parameters)) === '0x' + market.paramsHash,
    expectedRequest: snap.claim.parameters === priceParameters([...market.a.ids, ...market.b.ids]),
    prices: pricesIn(snap.claim),
  };
}

/**
 * "Try to tamper": copies the starting-price proof, raises one CoinGecko price by 1%, and reruns the checks.
 * The attestor signed the original bytes, so the edited claim recovers to a different signer and fails.
 */
export async function tamperInBrowser(c: Connection, id: string) {
  const address = marketPda(BigInt(id));
  const [account, config] = await c.getMultipleAccountsInfo([address, configPda()], 'confirmed');
  if (!account || !config) throw new Error('Solana devnet has no such market');
  const market = decodeMarket(address.toBase58(), account.data), { toleranceS, attestors } = decodeConfig(config.data);
  const open = await findSnapshot(c, market, 0);
  if (!open) throw new Error('This market has no starting-price proof yet');
  const coin = market.a.ids[0], before = pricesIn(open.claim).get(coin)!;
  const after = String(Number(before) * 1.01);
  const ctx = JSON.parse(open.claim.context);
  ctx.extractedParameters.body = ctx.extractedParameters.body.replace(`"${coin}":{"usd":${before}}`, `"${coin}":{"usd":${after}}`);
  const forged = { ...open, claim: { ...open.claim, context: JSON.stringify(ctx) } };
  const signer = { real: recoverSigner(open.claim), forged: (() => { try { return recoverSigner(forged.claim); } catch { return 'no valid signer'; } })() };
  const report = verifyMarket({ market: { ...market, state: 0, closeTs: 0 }, toleranceS, onChainAttestors: attestors, open: forged });
  return { coin, before, after, signer, trusted: attestors, report };
}
