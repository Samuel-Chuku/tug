import { toKey } from '../../../lib/base58.ts';
import { getMyBets, limited, problem } from '../../../lib/server.ts';
export const dynamic = 'force-dynamic';
/** Cold reads from Solana devnet can take 10-15 s on a fresh server. */
export const maxDuration = 60;
export async function GET(req: Request) {
  const owner = toKey(new URL(req.url).searchParams.get('owner'));
  if (!owner) return problem(400, 'owner must be a Solana address');
  if (limited(req)) return problem(429, 'Too many requests. Try again in a minute.');
  try {
    return Response.json({ bets: await getMyBets(owner) }, { headers: { 'cache-control': 'no-store' } });
  } catch { return problem(503, 'Solana devnet is not answering. Try again shortly.'); }
}
