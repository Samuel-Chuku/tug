import { getBase58Decoder } from '@solana/kit';
/** Bytes to base58 text. */
export default (b: Uint8Array): string => getBase58Decoder().decode(b);
