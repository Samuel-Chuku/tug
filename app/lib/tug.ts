/** The tug program, as the app needs it: addresses, decoding, and the three instructions a user signs. Runs in the browser too. */
import { Buffer } from 'buffer';
import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';

export const PROGRAM = new PublicKey('EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S');
export const USDC = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const TOKEN = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

/** The first 8 bytes of sha256 of each name. A test recomputes them. */
export const DISC = {
  'account:Market': [219, 190, 213, 55, 0, 227, 198, 154],
  'global:enter': [139, 49, 209, 114, 88, 91, 77, 134],
  'global:claim': [62, 198, 214, 193, 213, 159, 108, 210],
  'global:refund': [2, 96, 183, 251, 63, 208, 46, 46],
  'global:init_buffer': [123, 211, 233, 210, 166, 139, 218, 60],
  'global:write_buffer': [164, 194, 69, 154, 75, 169, 228, 85],
  'global:submit_snapshot': [38, 160, 21, 51, 100, 75, 87, 198],
  'event:SnapshotAccepted': [151, 157, 38, 11, 187, 3, 245, 211],
};

const u64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, n, true); return b; };
const find = (seeds: (string | Uint8Array)[], program = PROGRAM) =>
  PublicKey.findProgramAddressSync(seeds.map(s => (typeof s === 'string' ? Buffer.from(s) : s)), program)[0];
export const configPda = () => find(['config']);
export const marketPda = (id: bigint) => find(['market', u64(id)]);
export const vaultPda = (market: PublicKey) => find(['vault', market.toBytes()]);
export const positionPda = (market: PublicKey, owner: PublicKey) => find(['position', market.toBytes(), owner.toBytes()]);
export const bufferPda = (market: PublicKey, submitter: PublicKey, kind: 0 | 1) => find(['buf', market.toBytes(), submitter.toBytes(), new Uint8Array([kind])]);
export const ataPda = (owner: PublicKey) => find([owner.toBytes(), TOKEN.toBytes(), USDC.toBytes()], ATA);

// ---- accounts. Everything is JSON-safe: big numbers are strings.

export type Side = { label: string; ids: string[]; weights: number[] };
export type Market = {
  id: string; address: string; state: 0 | 1 | 2 | 3; lockTs: number; endTs: number; a: Side; b: Side; paramsHash: string;
  openTs: number; openPrices: string[]; openSubmitter: string; closeTs: number; closeSubmitter: string;
  poolA: string; poolB: string; feePaid: string; winner: number; rA: string; rB: string;
  betsA: number; betsB: number;
  /** The team's starter bets on each side, in base units. Filled in by the server. */
  seedA?: string; seedB?: string;
};
export type Config = { feeBps: number; minStake: string; maxStake: string; toleranceS: number; paused: boolean; attestors: string[] };
export type Position = { marketId: string; side: 0 | 1; amount: string; claimed: boolean };

function reader(d: Uint8Array) {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let o = 0;
  const step = (n: number) => { const at = o; o += n; if (o > d.length) throw new Error('account is too short'); return at; };
  const r = {
    skip: (n: number) => void step(n),
    u8: () => d[step(1)], u16: () => v.getUint16(step(2), true), u32: () => v.getUint32(step(4), true),
    u64: () => v.getBigUint64(step(8), true), i64: () => Number(v.getBigInt64(step(8), true)),
    u128: () => { const at = step(16); return v.getBigUint64(at, true) + (v.getBigUint64(at + 8, true) << 64n); },
    i128: () => { const at = step(16); return v.getBigUint64(at, true) + (v.getBigInt64(at + 8, true) << 64n); },
    bytes: (n: number) => { const at = step(n); return d.subarray(at, at + n); },
    key: () => new PublicKey(r.bytes(32)).toBase58(),
  };
  return r;
}
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const times = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

export function decodeMarket(address: string, data: Uint8Array): Market {
  const r = reader(data);
  if (!r.bytes(8).every((b, i) => b === DISC['account:Market'][i])) throw new Error('not a market');
  const side = (): Side => {
    const label = text(r.bytes(24)).replace(/\0+$/, ''), raw = times(10, () => r.bytes(40)), lens = r.bytes(10);
    return { label, ids: raw.map((b, i) => text(b.subarray(0, lens[i]))), weights: times(10, () => r.u16()) };
  };
  const id = String(r.u64()), state = r.u8() as Market['state'], lockTs = r.i64(), endTs = r.i64(), a = side(), b = side();
  const paramsHash = Buffer.from(r.bytes(32)).toString('hex');
  const openTs = r.i64(), openPrices = times(20, () => String(r.u128())), openSubmitter = r.key(), closeTs = r.i64(), closeSubmitter = r.key();
  return {
    id, address, state, lockTs, endTs, a, b, paramsHash, openTs, openPrices, openSubmitter, closeTs, closeSubmitter,
    poolA: String(r.u64()), poolB: String(r.u64()), feePaid: String(r.u64()), winner: r.u8(), rA: String(r.i128()), rB: String(r.i128()), betsA: r.u32(), betsB: r.u32(),
  };
}

export function decodeConfig(data: Uint8Array): Config {
  const r = reader(data);
  r.skip(8 + 32 * 4);
  const count = r.u8(), list = times(8, () => '0x' + Buffer.from(r.bytes(20)).toString('hex'));
  const feeBps = r.u16();
  r.skip(8);
  const toleranceS = r.u32();
  r.skip(4);
  const minStake = String(r.u64()), maxStake = String(r.u64());
  r.skip(1);
  return { feeBps, minStake, maxStake, toleranceS, paused: r.u8() === 1, attestors: list.slice(0, count) };
}

export function decodePosition(marketId: string, data: Uint8Array): Position {
  const r = reader(data);
  r.skip(8 + 32);
  return { marketId, side: r.u8() as 0 | 1, amount: String(r.u64()), claimed: r.u8() === 1 };
}

/** The attestor named in a SnapshotAccepted event for this market and kind, from a transaction's logs. */
export function snapshotEvent(logs: string[], market: string, kind: 0 | 1): { ts: number; attestor: string } | undefined {
  for (const l of logs) {
    if (!l.startsWith('Program data: ')) continue;
    const d = new Uint8Array(Buffer.from(l.slice(14), 'base64'));
    if (d.length < 101 || !DISC['event:SnapshotAccepted'].every((x, i) => d[i] === x)) continue;
    const r = reader(d);
    r.skip(8);
    if (r.key() !== market || r.u8() !== kind) continue;
    return { ts: r.i64(), attestor: '0x' + Buffer.from(r.bytes(20)).toString('hex') };
  }
  return undefined;
}

// ---- instructions

const meta = (pubkey: PublicKey, isWritable: boolean, isSigner = false) => ({ pubkey, isWritable, isSigner });
const ix = (name: 'enter' | 'claim' | 'refund', keys: ReturnType<typeof meta>[], ...args: Uint8Array[]) =>
  new TransactionInstruction({ programId: PROGRAM, keys, data: Buffer.concat([Uint8Array.from(DISC[`global:${name}`]), ...args]) });

/** Creates the user's USDC account. Does nothing if it already exists. */
export const createAtaIx = (owner: PublicKey) => new TransactionInstruction({
  programId: ATA, data: Buffer.from([1]),
  keys: [meta(owner, true, true), meta(ataPda(owner), true), meta(owner, false), meta(USDC, false), meta(SystemProgram.programId, false), meta(TOKEN, false)],
});
export const enterIx = (owner: PublicKey, market: PublicKey, side: 0 | 1, amount: bigint) =>
  ix('enter', [meta(owner, true, true), meta(configPda(), false), meta(market, true), meta(vaultPda(market), true), meta(positionPda(market, owner), true), meta(ataPda(owner), true), meta(TOKEN, false), meta(SystemProgram.programId, false)], new Uint8Array([side]), u64(amount));
const payout = (name: 'claim' | 'refund') => (owner: PublicKey, market: PublicKey) =>
  ix(name, [meta(owner, false, true), meta(market, true), meta(vaultPda(market), true), meta(positionPda(market, owner), true), meta(ataPda(owner), true), meta(TOKEN, false)]);
export const claimIx = payout('claim');
export const refundIx = payout('refund');

/** Quick tugs (design doc §4.5): 5-minute markets whose proof window is capped at 240 s and stale grace at 900 s. */
export const QUICK_S = 300;
export const isQuick = (m: { lockTs: number; endTs: number }): boolean => m.endTs - m.lockTs === QUICK_S;
export const tolFor = (m: { lockTs: number; endTs: number }, toleranceS: number): number => (isQuick(m) ? Math.min(toleranceS, 240) : toleranceS);
export const graceFor = (m: { lockTs: number; endTs: number }, graceS: number): number => (isQuick(m) ? Math.min(graceS, 900) : graceS);
/** "15 minutes" or "4 minutes", for check labels. */
export const windowText = (s: number): string => `${Math.round(s / 60)} minutes`;
