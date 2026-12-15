import { duels, OpsError, quickTug } from '../../../lib/ops.ts';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export function GET() {
  return Response.json({ duels: duels() }, { headers: { 'cache-control': 'public, s-maxage=3600' } });
}
export async function POST(req: Request) {
  try {
    const { duel } = await req.json().catch(() => ({}));
    return Response.json(await quickTug(Number(duel)), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof OpsError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
    console.error('quick tug failed', e instanceof Error ? e.name : '');
    return Response.json({ error: 'The quick tug could not be started. Nothing was charged. Try again in a minute.' }, { status: 502 });
  }
}
