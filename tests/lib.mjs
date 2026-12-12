// Shared test helpers: account fixtures, claim signing, instruction encoding.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { keccak256, toUtf8Bytes } from 'ethers';
import { AccountRole, address, getAddressEncoder, getProgramDerivedAddress } from '@solana/kit';

export const PROGRAM = address(fs.readFileSync(new URL('../programs/tug/src/lib.rs', import.meta.url), 'utf8').match(/declare_id!\("(.+?)"\)/)[1]);
/** 20 coin ids for tests. Prices in tests are made up; a real proof comes from devnet (real-proof.mjs). */
export const SAMPLE_IDS = ['ai16z', 'aixbt', 'arc', 'bonk', 'book-of-meme', 'cat-in-a-dogs-world', 'dogecoin', 'dogwifcoin', 'fartcoin', 'gigachad-2', 'goatseus-maximus', 'griffain', 'moo-deng', 'peanut-the-squirrel', 'popcat', 'pudgy-penguins', 'pump-fun', 'swarms', 'virtual-protocol', 'zerebro'];
export const SAMPLE_TS = 1796991684;
/** Reclaim's attestor address, the one the devnet program trusts. A public address, not a key. */
export const SAMPLE_ATTESTOR = '0x244897572368eadf65bfbc5aec98d8e5443a9072';
/** The request a market commits to, in the exact layout zkFetch signs (no prices in it). */
export const sampleParameters = (ids = SAMPLE_IDS) => JSON.stringify({
  url: `https://pro-api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd&precision=full`, method: 'GET', headers: { accept: 'application/json' },
  responseMatches: [{ value: '(?<body>\\{.*\\})', type: 'regex' }], responseRedactions: [{ regex: '(?<body>\\{.*\\})' }],
});
const SYSTEM = address('11111111111111111111111111111111');

const disc = s => createHash('sha256').update(s).digest().subarray(0, 8);
const pk = a => Buffer.from(getAddressEncoder().encode(a));
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64 = n => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const hex = h => Buffer.from(h.replace(/^0x/, ''), 'hex');
const str = s => { const b = Buffer.from(s); return Buffer.concat([u32(b.length), b]); };

const pda = seeds => getProgramDerivedAddress({ programAddress: PROGRAM, seeds });
export const configPda = () => pda(['config']);
export const marketPda = id => pda(['market', u64(id)]);
export const bufferPda = async (market, owner, kind) => (await pda(['buf', pk(market), pk(owner), Buffer.from([kind])]))[0];

export function configData({ keeper, attestors, bump }) {
  const list = Buffer.alloc(160);
  attestors.forEach((a, i) => hex(a).copy(list, i * 20));
  return Buffer.concat([disc('account:Config'), pk(SYSTEM), pk(keeper), pk(SYSTEM), pk(SYSTEM), Buffer.from([attestors.length]), list,
    u16(200), u64(250000), u32(900), u32(7200), u64(1), u64(1e9), Buffer.from([1, 0, 0, bump])]);
}

export function marketData({ id, lockTs, endTs, ids, paramsHash, bump }) {
  const side = l => Buffer.concat([Buffer.alloc(24), ...l.map(x => { const b = Buffer.alloc(40); b.write(x); return b; }),
    Buffer.from(l.map(x => x.length)), ...l.map(() => u16(1000))]);
  return Buffer.concat([disc('account:Market'), u64(id), Buffer.from([0]), i64(lockTs), i64(endTs), side(ids.slice(0, 10)), side(ids.slice(10)),
    hex(paramsHash), i64(0), Buffer.alloc(320), Buffer.alloc(32), i64(0), Buffer.alloc(32), Buffer.alloc(24), Buffer.from([0]), Buffer.alloc(32), Buffer.alloc(12), Buffer.from([bump, 0])]);
}

const OPEN_TS = 8 + 8 + 1 + 16 + 454 * 2 + 32;
const u128 = (d, o) => d.readBigUInt64LE(o) + (d.readBigUInt64LE(o + 8) << 64n);
const i128 = (d, o) => d.readBigUInt64LE(o) + (d.readBigInt64LE(o + 8) << 64n);
export function readMarket(d) {
  d = Buffer.from(d);
  const p = OPEN_TS + 8, c = p + 320 + 32, w = c + 8 + 32 + 24;
  return {
    state: d[16],
    openTs: Number(d.readBigInt64LE(OPEN_TS)),
    prices: Array.from({ length: 20 }, (_, i) => u128(d, p + i * 16)),
    closeTs: Number(d.readBigInt64LE(c)),
    poolA: d.readBigUInt64LE(c + 40), poolB: d.readBigUInt64LE(c + 48), fee: d.readBigUInt64LE(c + 56),
    winner: d[w], rA: i128(d, w + 1), rB: i128(d, w + 17),
    positionsA: d.readUInt32LE(w + 33), positionsB: d.readUInt32LE(w + 37), claimsLeft: d.readUInt32LE(w + 41),
  };
}

export const paramsHash = p => keccak256(toUtf8Bytes(p));
/** An unsigned claim for the sample request at SAMPLE_TS. Sign it with sign(). */
export const baseClaim = () => ({ provider: 'http', parameters: sampleParameters(), context: '', owner: '0x945caf963a09b1766f9b47b3fa5c5370dd65680e', timestampS: SAMPLE_TS, epoch: 1 });

export async function sign(claim, wallet) {
  const id = keccak256(toUtf8Bytes(`${claim.provider}\n${claim.parameters}\n${claim.context}`));
  return { ...claim, signature: await wallet.signMessage([id, claim.owner, claim.timestampS, claim.epoch].join('\n')) };
}

export const encodeClaim = c => Buffer.concat([str(c.provider), str(c.parameters), str(c.context), str(c.owner), u32(c.timestampS), u32(c.epoch), hex(c.signature)]);

/** A context in the exact layout the attestor signs. */
export const context = ({ body, message = 'tug:v1:test:open' }) => JSON.stringify({
  contextAddress: '0x0000000000000000000000000000000000000000', contextMessage: message, extractedParameters: { body },
  pcr0_k: 'snp-app:aa', pcr0_t: 'snp-app:bb', providerHash: '0xcc', tee_session_id: 'dd',
});

const W = AccountRole.WRITABLE, R = AccountRole.READONLY;
const signer = (s, role = AccountRole.WRITABLE_SIGNER) => ({ address: s.address, role, signer: s });
const acc = (a, role) => ({ address: a, role });
const ix = (name, accounts, ...args) => ({ programAddress: PROGRAM, accounts, data: Buffer.concat([disc('global:' + name), ...args]) });

export const computeIx = () => ({ programAddress: address('ComputeBudget111111111111111111111111111111'), data: Buffer.concat([Buffer.from([2]), u32(1_400_000)]) });
export const initBufferIx = (who, config, market, buffer, kind, len) => ix('init_buffer', [signer(who), acc(config, R), acc(market, R), acc(buffer, W), acc(SYSTEM, R)], Buffer.from([kind]), u16(len));
export const writeBufferIx = (who, config, buffer, offset, bytes) => ix('write_buffer', [signer(who, AccountRole.READONLY_SIGNER), acc(config, R), acc(buffer, W)], u16(offset), u32(bytes.length), bytes);
export const submitIx = (who, config, market, buffer, kind) => ix('submit_snapshot', [signer(who), acc(config, R), acc(market, W), acc(buffer, W)], Buffer.from([kind]));
export const closeBufferIx = (who, buffer, kind) => ix('close_buffer', [signer(who), acc(buffer, W)], Buffer.from([kind]));

// ---- full program: PDAs, SPL accounts and the remaining instructions
export const TOKEN = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const LOADER = address('BPFLoaderUpgradeab1e11111111111111111111111');
export const vaultPda = async market => (await pda(['vault', pk(market)]))[0];
export const positionPda = async (market, owner) => (await pda(['position', pk(market), pk(owner)]))[0];
export const programDataPda = async () => (await getProgramDerivedAddress({ programAddress: LOADER, seeds: [pk(PROGRAM)] }))[0];
export { LOADER, pk };
export const mintData = () => Buffer.concat([Buffer.alloc(36), u64(0), Buffer.from([6, 1]), Buffer.alloc(36)]);
export const tokenData = (mint, owner, amount) => Buffer.concat([pk(mint), pk(owner), u64(amount), Buffer.alloc(36), Buffer.from([1]), Buffer.alloc(12 + 8 + 36)]);
export const tokenAmount = d => Buffer.from(d).readBigUInt64LE(64);

export const defaultParams = { feeBps: 200, reward: 250_000, tolerance: 900, grace: 7200, min: 1, max: 1_000_000_000_000, short: true };
const paramBytes = p => Buffer.concat([u16(p.feeBps), u64(p.reward), u32(p.tolerance), u32(p.grace), u64(p.min), u64(p.max), Buffer.from([p.short ? 1 : 0])]);
const attestorBytes = l => Buffer.concat([u32(l.length), ...l.map(hex)]);
const sideBytes = s => Buffer.concat([str(s.label), u32(s.ids.length), ...s.ids.map(str), u32(s.weights.length), ...s.weights.map(u16)]);

export const initConfigIx = (admin, config, mint, programData, { keeper, treasury, attestors, params }) => ix('initialize_config',
  [signer(admin), acc(config, W), acc(mint, R), acc(PROGRAM, R), acc(programData, R), acc(SYSTEM, R)], pk(keeper), pk(treasury), attestorBytes(attestors), paramBytes(params));
const adminIx = (name, admin, config, ...args) => ix(name, [signer(admin, AccountRole.READONLY_SIGNER), acc(config, W)], ...args);
export const setAttestorsIx = (a, c, list) => adminIx('set_attestors', a, c, attestorBytes(list));
export const setParamsIx = (a, c, p) => adminIx('set_params', a, c, paramBytes(p));
export const setKeeperIx = (a, c, k) => adminIx('set_keeper', a, c, pk(k));
export const pauseIx = (a, c) => adminIx('pause', a, c);
export const unpauseIx = (a, c) => adminIx('unpause', a, c);
export const createMarketIx = (keeper, config, market, vault, mint, m) => ix('create_market',
  [signer(keeper), acc(config, R), acc(market, W), acc(vault, W), acc(mint, R), acc(TOKEN, R), acc(SYSTEM, R)],
  u64(m.id), sideBytes(m.a), sideBytes(m.b), hex(m.paramsHash), i64(m.lockTs), i64(m.endTs));
export const enterIx = (owner, config, market, vault, position, token, side, amount) => ix('enter',
  [signer(owner), acc(config, R), acc(market, W), acc(vault, W), acc(position, W), acc(token, W), acc(TOKEN, R), acc(SYSTEM, R)], Buffer.from([side]), u64(amount));
export const settleIx = (config, market, vault, treasury, openTok, closeTok) => ix('settle',
  [acc(config, R), acc(market, W), acc(vault, W), acc(treasury, W), acc(openTok, W), acc(closeTok, W), acc(TOKEN, R)]);
export const voidIx = (config, market) => ix('void_if_stale', [acc(config, R), acc(market, W)]);
const payoutIx = name => (owner, market, vault, position, token) => ix(name,
  [signer(owner, AccountRole.READONLY_SIGNER), acc(market, W), acc(vault, W), acc(position, W), acc(token, W), acc(TOKEN, R)]);
export const claimIx = payoutIx('claim');
export const refundIx = payoutIx('refund');
export const closeMarketIx = (admin, config, market, vault, treasury) => ix('close_market',
  [signer(admin), acc(config, R), acc(market, W), acc(vault, W), acc(treasury, W), acc(TOKEN, R)]);
