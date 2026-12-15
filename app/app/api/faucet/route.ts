import { fund, OpsError } from '../../../lib/ops.ts';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    const { address } = await req.json().catch(() => ({}));
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    return Response.json(await fund(String(address ?? ''), ip), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    if (e instanceof OpsError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
    console.error('faucet failed', e instanceof Error ? e.name : '');
    return Response.json({ error: 'Test money could not be sent. Nothing left your side. Try again in a minute.' }, { status: 502 });
  }
}
