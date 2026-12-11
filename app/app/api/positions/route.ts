import { toKey } from '../../../lib/base58.ts';
import { getPositions, limited, problem } from '../../../lib/server.ts';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const owner = toKey(new URL(req.url).searchParams.get('owner'));
  if (!owner) return problem(400, 'owner must be a Solana address');
  if (limited(req)) return problem(429, 'Too many requests. Try again in a minute.');
  try {
    return Response.json({ positions: await getPositions(owner) }, { headers: { 'cache-control': 'no-store' } });
  } catch { return problem(503, 'Solana devnet is not answering. Try again shortly.'); }
}
