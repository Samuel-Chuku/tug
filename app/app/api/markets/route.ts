import { getConfig, getMarkets, problem } from '../../../lib/server.ts';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const [markets, config] = await Promise.all([getMarkets(), getConfig()]);
    return Response.json({ markets, config }, { headers: { 'cache-control': 'public, s-maxage=5, stale-while-revalidate=30' } });
  } catch { return problem(503, 'Solana devnet is not answering. Try again shortly.'); }
}
