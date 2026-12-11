/** The rotation. Labels are at most 24 characters. */
export type Duel = { a: { category: string; label: string }; b: { category: string; label: string } };

const C = {
  ai: { category: 'ai-agents', label: 'AI Agents' },
  solMemes: { category: 'solana-meme-coins', label: 'Solana Memes' },
  depin: { category: 'depin', label: 'DePIN' },
  gaming: { category: 'gaming', label: 'Gaming' },
  rwa: { category: 'real-world-assets-rwa', label: 'Real World Assets' },
  aiAll: { category: 'artificial-intelligence', label: 'Artificial Intelligence' },
  memes: { category: 'meme-token', label: 'Memes' },
};

export const DUELS: Duel[] = [
  { a: C.ai, b: C.solMemes },
  { a: C.depin, b: C.gaming },
  { a: C.rwa, b: C.memes },
  { a: C.ai, b: C.gaming },
  { a: C.depin, b: C.solMemes },
  { a: C.rwa, b: C.gaming },
  { a: C.aiAll, b: C.memes },
  { a: C.rwa, b: C.solMemes },
];

/** Coins in these CoinGecko categories never enter a basket: they track something else's price. */
export const DENYLIST = ['stablecoins', 'wrapped-tokens', 'bridged-tokens', 'liquid-staking-tokens', 'liquid-restaking-tokens', 'tokenized-products', 'lp-tokens', 'rebase-tokens', 'synthetic', 'yield-bearing-stablecoins', 'tokenized-gold', 'tokenized-stock'];
