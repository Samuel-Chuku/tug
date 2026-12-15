/** The tug program: addresses, account decoding and instruction encoding. */
import { createHash } from 'node:crypto';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { AccountRole, address, getAddressDecoder, getAddressEncoder, getProgramDerivedAddress, type Address, type Instruction, type KeyPairSigner } from '@solana/kit';

export const PROGRAM = address('EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S');
export const USDC = address('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const SYSTEM = address('11111111111111111111111111111111');
const TOKEN = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const LOADER = address('BPFLoaderUpgradeab1e11111111111111111111111');
const COMPUTE = address('ComputeBudget111111111111111111111111111111');

export const OPEN = 0, CLOSE = 1;
export type Kind = 0 | 1;
export const STATE = { open: 0, settled: 1, voided: 2, closed: 3 } as const;

const disc = (s: string) => createHash('sha256').update(s).digest().subarray(0, 8);
export const MARKET_DISC = disc('account:Market');
const pk = (a: Address) => Buffer.from(getAddressEncoder().encode(a));
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n: number | bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const str = (s: string) => { const b = Buffer.from(s); return Buffer.concat([u32(b.length), b]); };
const hex = (h: string) => Buffer.from(h.replace(/^0x/, ''), 'hex');

const pda = async (seeds: (string | Buffer)[], programAddress: Address = PROGRAM): Promise<Address> =>
  (await getProgramDerivedAddress({ programAddress, seeds }))[0];
export const configPda = () => pda(['config']);
export const marketPda = (id: number | bigint) => pda(['market', u64(id)]);
export const vaultPda = (market: Address) => pda(['vault', pk(market)]);
export const bufferPda = (market: Address, owner: Address, kind: Kind) => pda(['buf', pk(market), pk(owner), Buffer.from([kind])]);
export const positionPda = (market: Address, owner: Address) => pda(['position', pk(market), pk(owner)]);
export const ataPda = (owner: Address) => pda([pk(owner), pk(TOKEN), pk(USDC)], ATA);

// ---- the CoinGecko request a market is bound to

export const PRICE_REGEX = '(?<body>\\{.*\\})';
export const priceUrl = (ids: string[]): string =>
  `https://pro-api.coingecko.com/api/v3/simple/price?ids=${[...ids].sort().join(',')}&vs_currencies=usd&precision=full`;
/** Byte for byte what Reclaim's TEE puts in a claim's `parameters` (confirmed in S1). */
export const priceParameters = (ids: string[]): string =>
  JSON.stringify({ url: priceUrl(ids), method: 'GET', headers: { accept: 'application/json' }, responseMatches: [{ value: PRICE_REGEX, type: 'regex' }], responseRedactions: [{ regex: PRICE_REGEX }] });
export const paramsHash = (ids: string[]): string => Buffer.from(keccak_256(Buffer.from(priceParameters(ids)))).toString('hex');

// ---- accounts

export type Side = { label: string; ids: string[]; weights: number[] };
export type Market = {
  address: Address; id: bigint; state: number; lockTs: number; endTs: number; a: Side; b: Side; paramsHash: string;
  openTs: number; openSubmitter: Address; closeTs: number; closeSubmitter: Address; poolA: bigint; poolB: bigint;
  feePaid: bigint; winner: number; rA: bigint; rB: bigint; claimsLeft: number;
};

export function decodeMarket(addr: Address, data: Uint8Array): Market {
  const d = Buffer.from(data);
  if (!d.subarray(0, 8).equals(MARKET_DISC)) throw new Error('not a market account');
  let o = 8;
  const take = (n: number) => { const s = d.subarray(o, o + n); o += n; return s; };
  const big = () => take(8).readBigUInt64LE();
  const time = () => Number(take(8).readBigInt64LE());
  const key = () => getAddressDecoder().decode(take(32));
  const wide = () => { const s = take(16); return s.readBigUInt64LE(0) + (s.readBigInt64LE(8) << 64n); };
  const side = (): Side => {
    const label = take(24).toString().replace(/\0+$/, '');
    const raw = Array.from({ length: 10 }, () => take(40)), lens = [...take(10)];
    return { label, ids: raw.map((r, i) => r.subarray(0, lens[i]).toString()), weights: Array.from({ length: 10 }, () => take(2).readUInt16LE()) };
  };
  const id = big(), state = take(1)[0], lockTs = time(), endTs = time(), a = side(), b = side();
  const hash = take(32).toString('hex'), openTs = time();
  take(320);
  const openSubmitter = key(), closeTs = time(), closeSubmitter = key(), poolA = big(), poolB = big(), feePaid = big();
  const winner = take(1)[0], rA = wide(), rB = wide();
  take(8);
  return { address: addr, id, state, lockTs, endTs, a, b, paramsHash: hash, openTs, openSubmitter, closeTs, closeSubmitter, poolA, poolB, feePaid, winner, rA, rB, claimsLeft: take(4).readUInt32LE() };
}

export function decodeConfig(data: Uint8Array) {
  const d = Buffer.from(data), key = (o: number) => getAddressDecoder().decode(d.subarray(o, o + 32));
  let o = 137;
  const attestors = Array.from({ length: d[136] }, (_, i) => '0x' + d.subarray(o + i * 20, o + (i + 1) * 20).toString('hex'));
  o += 160 + 2 + 8;
  const params: Params = { feeBps: d.readUInt16LE(297), reward: Number(d.readBigUInt64LE(299)), tolerance: d.readUInt32LE(o), grace: d.readUInt32LE(o + 4), min: Number(d.readBigUInt64LE(o + 8)), max: Number(d.readBigUInt64LE(o + 16)), short: d[o + 24] === 1 };
  return { admin: key(8), keeper: key(40), treasury: key(72), usdcMint: key(104), attestors, toleranceS: params.tolerance, voidGraceS: params.grace, paused: d[o + 25] === 1, params };
}

// ---- claims

export type Claim = { provider: string; parameters: string; context: string; owner: string; timestampS: number; epoch: number; signature: string };
export const encodeClaim = (c: Claim): Buffer =>
  Buffer.concat([str(c.provider), str(c.parameters), str(c.context), str(c.owner.toLowerCase()), u32(c.timestampS), u32(c.epoch), hex(c.signature)]);

// ---- instructions

const { READONLY: R, WRITABLE: W, READONLY_SIGNER: RS, WRITABLE_SIGNER: WS } = AccountRole;
const acc = (a: Address, role: AccountRole) => ({ address: a, role });
const sign = (s: KeyPairSigner, role: AccountRole = WS) => ({ address: s.address, role, signer: s });
const ix = (name: string, accounts: ReturnType<typeof acc>[], ...args: Buffer[]): Instruction =>
  ({ programAddress: PROGRAM, accounts, data: Buffer.concat([disc('global:' + name), ...args]) });
const sideBytes = (s: Side) => Buffer.concat([str(s.label), u32(s.ids.length), ...s.ids.map(str), u32(s.weights.length), ...s.weights.map(u16)]);

export const computeLimitIx = (units: number): Instruction => ({ programAddress: COMPUTE, data: Buffer.concat([Buffer.from([2]), u32(units)]) });
export const computePriceIx = (microLamports: number): Instruction => ({ programAddress: COMPUTE, data: Buffer.concat([Buffer.from([3]), u64(microLamports)]) });

/** Creates a USDC account for `owner`. Does nothing if it already exists. */
export const createAtaIx = async (payer: KeyPairSigner, owner: Address): Promise<Instruction> => ({
  programAddress: ATA, data: Buffer.from([1]),
  accounts: [sign(payer), acc(await ataPda(owner), W), acc(owner, R), acc(USDC, R), acc(SYSTEM, R), acc(TOKEN, R)],
});

/** Moves devnet USDC between two owners' USDC accounts (SPL Token `Transfer`). */
export const transferUsdcIx = async (from: KeyPairSigner, to: Address, amount: bigint): Promise<Instruction> => ({
  programAddress: TOKEN, data: Buffer.concat([Buffer.from([3]), u64(amount)]),
  accounts: [acc(await ataPda(from.address), W), acc(await ataPda(to), W), sign(from, RS)],
});
/** Moves lamports (System `Transfer`). */
export const transferSolIx = (from: KeyPairSigner, to: Address, lamports: bigint): Instruction => ({
  programAddress: SYSTEM, data: Buffer.concat([u32(2), u64(lamports)]),
  accounts: [sign(from), acc(to, W)],
});

export type Params = { feeBps: number; reward: number; tolerance: number; grace: number; min: number; max: number; short: boolean };
const paramBytes = (p: Params) => Buffer.concat([u16(p.feeBps), u64(p.reward), u32(p.tolerance), u32(p.grace), u64(p.min), u64(p.max), Buffer.from([p.short ? 1 : 0])]);
export const setParamsIx = async (admin: KeyPairSigner, p: Params): Promise<Instruction> => ix('set_params', [sign(admin, RS), acc(await configPda(), W)], paramBytes(p));
export async function initConfigIx(admin: KeyPairSigner, a: { keeper: Address; treasury: Address; attestors: string[]; params: Params }): Promise<Instruction> {
  const programData = await pda([pk(PROGRAM)], LOADER);
  return ix('initialize_config', [sign(admin), acc(await configPda(), W), acc(USDC, R), acc(PROGRAM, R), acc(programData, R), acc(SYSTEM, R)],
    pk(a.keeper), pk(a.treasury), u32(a.attestors.length), ...a.attestors.map(hex), paramBytes(a.params));
}

export async function createMarketIx(keeper: KeyPairSigner, m: { id: number; a: Side; b: Side; lockTs: number; endTs: number }): Promise<Instruction> {
  const market = await marketPda(m.id);
  return ix('create_market', [sign(keeper), acc(await configPda(), R), acc(market, W), acc(await vaultPda(market), W), acc(USDC, R), acc(TOKEN, R), acc(SYSTEM, R)],
    u64(m.id), sideBytes(m.a), sideBytes(m.b), hex(paramsHash([...m.a.ids, ...m.b.ids])), i64(m.lockTs), i64(m.endTs));
}

export const initBufferIx = async (k: KeyPairSigner, market: Address, kind: Kind, len: number): Promise<Instruction> =>
  ix('init_buffer', [sign(k), acc(await configPda(), R), acc(market, R), acc(await bufferPda(market, k.address, kind), W), acc(SYSTEM, R)], Buffer.from([kind]), u16(len));
export const writeBufferIx = async (k: KeyPairSigner, market: Address, kind: Kind, offset: number, bytes: Buffer): Promise<Instruction> =>
  ix('write_buffer', [sign(k, RS), acc(await configPda(), R), acc(await bufferPda(market, k.address, kind), W)], u16(offset), u32(bytes.length), bytes);
export const closeBufferIx = async (k: KeyPairSigner, market: Address, kind: Kind): Promise<Instruction> =>
  ix('close_buffer', [sign(k), acc(await bufferPda(market, k.address, kind), W)], Buffer.from([kind]));
export const submitSnapshotIx = async (k: KeyPairSigner, market: Address, kind: Kind): Promise<Instruction> =>
  ix('submit_snapshot', [sign(k), acc(await configPda(), R), acc(market, W), acc(await bufferPda(market, k.address, kind), W)], Buffer.from([kind]));
export const settleIx = async (m: Market, treasury: Address): Promise<Instruction> =>
  ix('settle', [acc(await configPda(), R), acc(m.address, W), acc(await vaultPda(m.address), W), acc(await ataPda(treasury), W), acc(await ataPda(m.openSubmitter), W), acc(await ataPda(m.closeSubmitter), W), acc(TOKEN, R)]);
export const voidIfStaleIx = async (market: Address): Promise<Instruction> =>
  ix('void_if_stale', [acc(await configPda(), R), acc(market, W)]);
export const enterIx = async (owner: KeyPairSigner, market: Address, side: 0 | 1, amount: bigint): Promise<Instruction> =>
  ix('enter', [sign(owner), acc(await configPda(), R), acc(market, W), acc(await vaultPda(market), W), acc(await positionPda(market, owner.address), W), acc(await ataPda(owner.address), W), acc(TOKEN, R), acc(SYSTEM, R)], Buffer.from([side]), u64(amount));
const payoutIx = (name: 'claim' | 'refund') => async (owner: KeyPairSigner, market: Address): Promise<Instruction> =>
  ix(name, [sign(owner, RS), acc(market, W), acc(await vaultPda(market), W), acc(await positionPda(market, owner.address), W), acc(await ataPda(owner.address), W), acc(TOKEN, R)]);
export const claimIx = payoutIx('claim');
export const refundIx = payoutIx('refund');

export type Position = { side: number; amount: bigint; claimed: boolean };
export function decodePosition(data: Uint8Array): Position {
  const d = Buffer.from(data);
  return { side: d[40], amount: d.readBigUInt64LE(41), claimed: d[49] === 1 };
}
/** What a position can collect from its market right now. */
export function due(m: Pick<Market, 'state' | 'winner'>, p: Position | undefined): 'claim' | 'refund' | undefined {
  if (!p || p.claimed || p.amount === 0n) return undefined;
  if (m.state === STATE.voided) return 'refund';
  return m.state === STATE.settled && m.winner === p.side ? 'claim' : undefined;
}

/** Quick tugs (design doc §4.5): 5-minute markets whose proof window is capped at 240 s and stale grace at 900 s. */
export const QUICK_S = 300;
export const isQuick = (m: { lockTs: number; endTs: number }): boolean => m.endTs - m.lockTs === QUICK_S;
export const tolFor = (m: { lockTs: number; endTs: number }, toleranceS: number): number => (isQuick(m) ? Math.min(toleranceS, 240) : toleranceS);
export const graceFor = (m: { lockTs: number; endTs: number }, graceS: number): number => (isQuick(m) ? Math.min(graceS, 900) : graceS);
/** "15 minutes" or "4 minutes", for check labels. */
export const windowText = (s: number): string => `${Math.round(s / 60)} minutes`;
