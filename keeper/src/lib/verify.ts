/**
 * Rechecks a market from scratch (design doc §7). Nothing here trusts the keeper or the
 * program's answer: it recovers the attestor, reparses the prices and redoes the maths.
 */
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { priceParameters, STATE, tolFor, windowText, type Claim, type Market } from './tug.ts';

export type Snapshot = { claim: Claim; submittedAt: number; tx: string };
export type Check = { ok: boolean; name: string; detail?: string };
export type Input = {
  market: Market; toleranceS: number; voidGraceS: number; onChainAttestors: string[];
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
  const { market: m } = x, checks: Check[] = [], ids = [...m.a.ids, ...m.b.ids];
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
