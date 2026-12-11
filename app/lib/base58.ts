import { PublicKey } from '@solana/web3.js';
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** Bytes to base58 text. */
export default function bs58(b: Uint8Array): string {
  let n = b.reduce((s, x) => s * 256n + BigInt(x), 0n), out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const x of b) { if (x) break; out = '1' + out; }
  return out;
}
/** A Solana address from user input, or undefined. */
export function toKey(s: string | null): PublicKey | undefined {
  try { return s && s.length <= 44 ? new PublicKey(s) : undefined; } catch { return undefined; }
}
