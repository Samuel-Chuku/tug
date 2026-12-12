// Types for real-proof.mjs (used by the keeper and app tests).
export declare const WRITES: string[];
export declare let realProofError: string;
export declare function realProof(): Promise<{ claim: { provider: string; parameters: string; context: string; owner: string; timestampS: number; epoch: number; signature: string }; attestor: string; ids: string[]; body: Record<string, { usd: number }>; bodyText: string } | undefined>;
