/** Reading bets out of a market's transaction history (Samuel, 12 Dec: show every bettor on the market page). */
import { DISC, PROGRAM } from './tug.ts';

export type Bet = { owner: string; side: 0 | 1; amount: string; ts: number; tx: string; team: boolean };
export type RawIx = { program: string; accounts: string[]; data: Uint8Array };

/** The `enter` calls in one transaction, for one market: owner is account 0, the market account 2; data is side then amount. */
export function entersIn(ixs: RawIx[], market: string): { owner: string; side: 0 | 1; amount: bigint }[] {
  const disc = DISC['global:enter'];
  return ixs.flatMap(ix => {
    if (ix.program !== PROGRAM.toBase58() || ix.accounts[2] !== market || ix.data.length !== 17 || !disc.every((b, i) => ix.data[i] === b)) return [];
    const side = ix.data[8], amount = new DataView(ix.data.buffer, ix.data.byteOffset, ix.data.byteLength).getBigUint64(9, true);
    return side === 0 || side === 1 ? [{ owner: ix.accounts[0], side, amount }] : [];
  });
}
