// Shared test helpers: account fixtures, claim signing, instruction encoding.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { keccak256, toUtf8Bytes } from 'ethers';
import { AccountRole, address, getAddressEncoder, getProgramDerivedAddress } from '@solana/kit';

export const PROGRAM = address(fs.readFileSync(new URL('../programs/tug/src/lib.rs', import.meta.url), 'utf8').match(/declare_id!\("(.+?)"\)/)[1]);
export const S1 = JSON.parse(fs.readFileSync(new URL('../programs/tug/fixtures/s1-proof.json', import.meta.url)));
export const S1_ATTESTOR = S1.proof.witnesses[0].id;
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
    hex(paramsHash), i64(0), Buffer.alloc(320), Buffer.alloc(32), i64(0), Buffer.alloc(32), Buffer.alloc(24), Buffer.from([0]), Buffer.alloc(32), Buffer.from([bump, 0])]);
}

const OPEN_TS = 8 + 8 + 1 + 16 + 454 * 2 + 32;
export function readMarket(d) {
  d = Buffer.from(d);
  const p = OPEN_TS + 8;
  return {
    openTs: Number(d.readBigInt64LE(OPEN_TS)),
    prices: Array.from({ length: 20 }, (_, i) => d.readBigUInt64LE(p + i * 16) + (d.readBigUInt64LE(p + i * 16 + 8) << 64n)),
    closeTs: Number(d.readBigInt64LE(p + 320 + 32)),
  };
}

export const paramsHash = p => keccak256(toUtf8Bytes(p));
export const s1Claim = () => { const c = S1.proof.claimData; return { provider: c.provider, parameters: c.parameters, context: c.context, owner: c.owner, timestampS: c.timestampS, epoch: c.epoch, signature: S1.proof.signatures[0] }; };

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
