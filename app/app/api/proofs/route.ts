import { getProofs, limited, problem } from '../../../lib/server.ts';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  if (limited(req)) return problem(429, 'Too many requests. Try again in a minute.');
  try {
    return Response.json(await getProofs(), { headers: { 'cache-control': 'public, s-maxage=60' } });
  } catch { return problem(503, 'Solana devnet is not answering. Try again shortly.'); }
}
