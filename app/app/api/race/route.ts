import { getMarket, getRace, limited, problem, validId } from '../../../lib/server.ts';
export const dynamic = 'force-dynamic';
/** Cold reads from Solana devnet can take 10-15 s on a fresh server. */
export const maxDuration = 60;
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('market');
  if (!validId(id)) return problem(400, 'market must be a market id');
  if (limited(req)) return problem(429, 'Too many requests. Try again in a minute.');
  try {
    const m = await getMarket(id);
    if (!m) return problem(404, 'There is no such market.');
    const { race, immutable } = await getRace(m);
    return Response.json(race, { headers: { 'cache-control': immutable ? 'public, s-maxage=31536000, immutable' : 'public, s-maxage=300, stale-while-revalidate=60' } });
  } catch { return problem(503, 'The race chart is unavailable. Try again shortly.'); }
}
