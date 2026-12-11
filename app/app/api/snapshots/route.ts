import { getMarket, getSnapshots, limited, problem, validId } from '../../../lib/server.ts';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('market');
  if (!validId(id)) return problem(400, 'market must be a market id');
  if (limited(req)) return problem(429, 'Too many requests. Try again in a minute.');
  try {
    const m = await getMarket(id);
    if (!m) return problem(404, 'There is no such market.');
    return Response.json({ snapshots: await getSnapshots(m) }, { headers: { 'cache-control': 'public, s-maxage=30' } });
  } catch { return problem(503, 'Solana devnet is not answering. Try again shortly.'); }
}
