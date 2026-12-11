/** What a market means to a person: its phase, live returns, payouts and amounts. Pure functions. */
import type { Config, Market, Position, Side } from './tug.ts';

export type Phase = 'open' | 'refunding' | 'locked' | 'live' | 'ended' | 'settling' | 'settled' | 'voided';

/** How far along a market is at `now` (seconds). */
export function phase(m: Market, now: number, toleranceS: number): Phase {
  if (m.state === 1 || (m.state === 3 && m.winner !== 255)) return 'settled';
  if (m.state !== 0) return 'voided';
  if (now < m.lockTs) return 'open';
  if (m.poolA === '0' || m.poolB === '0') return 'refunding';
  if (!m.openTs) return 'locked';
  if (now < m.endTs) return 'live';
  return m.closeTs && now > m.endTs + toleranceS ? 'settling' : 'ended';
}

export const PHASE_TEXT: Record<Phase, string> = {
  open: 'Open for bets', refunding: 'One side had no bets. Everyone will get a refund', locked: 'Bets closed. Waiting for the starting prices', live: 'Live', ended: 'Ended. Waiting for the final prices',
  settling: 'Ready to settle', settled: 'Settled', voided: 'Voided. Everyone gets a refund',
};

/** A basket's return so far, or undefined if any price is missing. Display only: the program does the real maths. */
export function liveReturn(side: Side, openPrices: string[], prices: Record<string, number | undefined>): number | undefined {
  let sum = 0;
  for (let i = 0; i < side.ids.length; i++) {
    const now = prices[side.ids[i]], open = Number(openPrices[i]) / 1e18;
    if (!now || !(open > 0)) return undefined;
    sum += (side.weights[i] / 10_000) * (now / open);
  }
  return sum - 1;
}

/** Both returns: recorded ones once the end prices are in, estimates from display prices before that. */
export function returns(m: Market, prices: Record<string, number | undefined>): { a?: number; b?: number; final: boolean } {
  if (m.closeTs) return { a: Number(m.rA) / 1e18, b: Number(m.rB) / 1e18, final: true };
  if (!m.openTs || !Number(m.openPrices[0])) return { final: false };
  return { a: liveReturn(m.a, m.openPrices.slice(0, 10), prices), b: liveReturn(m.b, m.openPrices.slice(10), prices), final: false };
}

/** What 1 USDC already on this side pays if it wins now. Undefined while a side is empty, since that market would refund. */
export function payoutPerUsdc(m: Market, side: 0 | 1, feeBps: number): number | undefined {
  const a = BigInt(m.poolA), b = BigInt(m.poolB);
  if (!a || !b) return undefined;
  const fee = ((a + b) * BigInt(feeBps)) / 10_000n;
  return Number(a + b - fee) / Number(side === 0 ? a : b);
}

/** What a position can collect now, in base units. Mirrors the program. */
export function collectable(m: Market, p: Position): { kind: 'claim' | 'refund'; amount: bigint } | undefined {
  if (p.claimed || BigInt(p.amount) === 0n) return undefined;
  if (m.state === 2) return { kind: 'refund', amount: BigInt(p.amount) };
  if (m.state !== 1 || p.side !== m.winner) return undefined;
  return { kind: 'claim', amount: share(m, p, BigInt(m.feePaid)) };
}

/** What a bet pays back if its side wins, including the stake, once `add` more is placed. Undefined if the other side is empty. */
export function previewPayout(m: Market, side: 0 | 1, already: bigint, add: bigint, feeBps: number): bigint | undefined {
  const a = BigInt(m.poolA) + (side === 0 ? add : 0n), b = BigInt(m.poolB) + (side === 1 ? add : 0n);
  if (!a || !b) return undefined;
  return share({ ...m, poolA: String(a), poolB: String(b) }, { marketId: m.id, side, amount: String(already + add), claimed: false }, ((a + b) * BigInt(feeBps)) / 10_000n);
}

/** How a finished or running past market came out, in words. */
export function result(m: Market, now: number, toleranceS: number): string {
  const at = phase(m, now, toleranceS);
  if (at === 'voided') return 'Voided. Everyone was refunded';
  if (at !== 'settled') return PHASE_TEXT[at];
  const r = [Number(m.rA) / 1e18, Number(m.rB) / 1e18];
  return `${m.winner === 0 ? m.a.label : m.b.label} won, ${percent(r[m.winner])} vs ${percent(r[1 - m.winner])}`;
}

/** "11 Dec, 15:00 UTC" */
export const when = (ts: number): string => {
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}, ${d.toISOString().slice(11, 16)} UTC`;
};

/** A position's part of the whole pool, after the fee, if its side wins. */
function share(m: Market, p: Position, fee: bigint): bigint {
  const a = BigInt(m.poolA), b = BigInt(m.poolB);
  return (BigInt(p.amount) * (a + b - fee)) / (p.side === 0 ? a : b);
}

/** Where one bet stands, in words. */
export function betStatus(m: Market, p: Position, now: number, c: Config): string {
  const at = phase(m, now, c.toleranceS);
  if (at === 'voided') return p.claimed ? 'Refunded' : `Refund of ${usdc(p.amount)} USDC ready`;
  if (at === 'settled') return p.side !== m.winner ? 'Lost' : `Won ${usdc(share(m, p, BigInt(m.feePaid)))} USDC. ${p.claimed ? 'Collected' : 'Ready to collect'}`;
  if (at === 'refunding') return PHASE_TEXT.refunding;
  const a = BigInt(m.poolA), b = BigInt(m.poolB), time = at === 'open' ? `. Betting closes in ${countdown(m.lockTs - now)}` : at === 'live' ? `. Ends in ${countdown(m.endTs - now)}` : '';
  const pays = a && b ? `. Pays ${usdc(share(m, p, ((a + b) * BigInt(c.feeBps)) / 10_000n))} USDC if it wins${at === 'open' ? ', at current pools' : ''}` : '';
  return PHASE_TEXT[at] + time + pays;
}

/** A person's bets: anything to collect first, then bets still running, then finished ones. Newest first in each. */
export function myBets(ms: Market[], ps: Position[]): { m: Market; p: Position; due: boolean }[] {
  const all = ms.flatMap(m => { const p = ps.find(x => x.marketId === m.id); return p && BigInt(p.amount) > 0n ? [{ m, p, due: !!collectable(m, p) }] : []; });
  const rank = (b: (typeof all)[number]) => (b.due ? 0 : b.m.state === 0 ? 1 : 2);
  return all.sort((x, y) => rank(x) - rank(y) || y.m.lockTs - x.m.lockTs);
}

/** "12.5" to 12500000n. Undefined for anything that isn't a plain amount with at most 6 decimals. */
export function parseUsdc(s: string): bigint | undefined {
  const m = s.trim().match(/^(\d{1,9})(?:\.(\d{0,6}))?$/);
  return m ? BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0')) : undefined;
}

/** Why this stake isn't allowed, or undefined if it is. */
export function stakeProblem(text: string, c: Config, balance: bigint | undefined, already: bigint): string | undefined {
  const n = parseUsdc(text);
  if (n === undefined) return 'Enter an amount in USDC, such as 5 or 2.50.';
  if (n < BigInt(c.minStake)) return `The smallest bet is ${usdc(c.minStake)} USDC.`;
  if (n + already > BigInt(c.maxStake)) return `The most you can have on one market is ${usdc(c.maxStake)} USDC.`;
  if (balance !== undefined && n > balance) return `You have ${usdc(balance)} devnet USDC.`;
  return undefined;
}

export const usdc = (n: bigint | string): string => (Number(n) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const percent = (r: number): string => `${r >= 0 ? '+' : '−'}${(Math.abs(r) * 100).toFixed(2)}%`;
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds)), two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${two(Math.floor(s / 60) % 60)}m` : `${Math.floor(s / 60)}m ${two(s % 60)}s`;
}

/** The markets to show first: the one taking bets, then the one running, then everything else, newest first. */
export function arrange(ms: Market[], now: number): { open?: Market; live?: Market; past: Market[] } {
  const going = ms.filter(m => m.state === 0);
  const open = going.filter(m => now < m.lockTs).sort((a, b) => a.lockTs - b.lockTs)[0];
  const live = going.filter(m => now >= m.lockTs).sort((a, b) => a.lockTs - b.lockTs).at(-1);
  return { open, live, past: ms.filter(m => m !== open && m !== live && now >= m.lockTs).sort((a, b) => b.lockTs - a.lockTs) };
}
