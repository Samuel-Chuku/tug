/** Config from `.env.local`, and redaction of every secret in it. */
const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is missing from .env.local`);
  return v;
};

export const env = {
  coingeckoKey: () => need('COINGECKO_API_KEY'),
  reclaimToken: () => need('RECLAIM_ORG_TOKEN'),
  rpcUrl: () => need('SOLANA_RPC_URL'),
  keeperKeypair: () => need('KEEPER_KEYPAIR_PATH').replace(/^~/, process.env.HOME ?? '~'),
  /** The two wallets that place starter bets. Never the keeper, which picks when prices are taken. Both unset means none. */
  seedKeypairs: (): [string, string] | undefined => {
    const [a, b] = ['SEED_KEYPAIR_PATH', 'SEED_KEYPAIR_PATH_2'].map(n => process.env[n]?.replace(/^~/, process.env.HOME ?? '~') || '');
    if (!a && !b) return undefined;
    if (!a || !b || a === b) throw new Error('SEED_KEYPAIR_PATH and SEED_KEYPAIR_PATH_2 must both be set, and differ');
    return [a, b];
  },
  /** Up to four more team wallets (SEED_KEYPAIR_PATH_3 to _6) for varied starter bets. */
  extraSeedKeypairs: (): string[] => [3, 4, 5, 6].map(n => process.env[`SEED_KEYPAIR_PATH_${n}`]?.replace(/^~/, process.env.HOME ?? '~') || '').filter(Boolean),
  /** The judge faucet's public address, watched for low funds. Optional. */
  faucetAddress: () => process.env.FAUCET_ADDRESS || undefined,
  discord: () => process.env.DISCORD_WEBHOOK_URL || undefined,
  /** UTC hours at which markets lock. `0,6,12,18` until submission, `12` from 16 Dec, empty for none. */
  lockHours: () => parseLockHours(process.env.MARKET_LOCK_HOURS_UTC ?? '0,6,12,18'),
};

export function parseLockHours(s: string): number[] {
  if (!s.trim()) return []; // no scheduled markets
  const hours = s.split(',').map(x => Number(x.trim()));
  if (!hours.length || hours.some(h => ![0, 6, 12, 18].includes(h))) throw new Error('MARKET_LOCK_HOURS_UTC may only contain 0, 6, 12 and 18');
  return [...new Set(hours)].sort((a, b) => a - b);
}

function secrets(): string[] {
  const out = ['COINGECKO_API_KEY', 'RECLAIM_ORG_TOKEN', 'SOLANA_RPC_URL', 'DISCORD_WEBHOOK_URL'].map(n => process.env[n] ?? '');
  try {
    out.push(...new URL(process.env.SOLANA_RPC_URL ?? '').searchParams.values());
  } catch {}
  return out.filter(s => s.length >= 8).sort((a, b) => b.length - a.length);
}

/** Every log line, alert and error goes through this before it leaves the process. */
export function redact(text: string): string {
  for (const s of secrets()) text = text.split(s).join('[redacted]');
  return text
    .replace(/CG-[A-Za-z0-9]{16,}/g, '[redacted]')
    .replace(/rorg_[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/(x-cg-(?:pro|demo)-api-key\\*"?\s*[:=]\s*\\*"?)[^\\",}\s]+/gi, '$1[redacted]')
    .replace(/([?&]api-key=)[^&\s"\\]+/gi, '$1[redacted]');
}
