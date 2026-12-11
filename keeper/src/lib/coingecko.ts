/** Plain CoinGecko calls, used to build baskets. Settlement prices never come from here. */
import { env } from './env.ts';
import { log, sleep } from './log.ts';

const BASE = 'https://pro-api.coingecko.com/api/v3';

export async function cg<T>(path: string): Promise<T> {
  let last: unknown;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(BASE + path, { headers: { 'x-cg-pro-api-key': env.coingeckoKey(), accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (r.ok) return (await r.json()) as T;
      last = new Error(`CoinGecko answered ${r.status}`);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) {
      last = e;
    }
    log('coingecko_retry', { path: path.split('?')[0], attempt: i + 1 });
    await sleep(1_000 * 2 ** i);
  }
  throw last;
}

export type Coin = { id: string; symbol: string; market_cap: number | null; total_volume: number | null; current_price: number | null; sparkline_in_7d?: { price: number[] } };

/** `history` adds a week of hourly prices. */
export const categoryCoins = (category: string, perPage = 100, history = true): Promise<Coin[]> =>
  cg(`/coins/markets?vs_currency=usd&category=${encodeURIComponent(category)}&order=market_cap_desc&per_page=${perPage}&page=1&sparkline=${history}`);

/** Which of these ids CoinGecko returns no price for. */
export async function unpriced(ids: string[]): Promise<string[]> {
  const j = await cg<Record<string, { usd?: number }>>(`/simple/price?ids=${ids.join(',')}&vs_currencies=usd&precision=full`);
  return ids.filter(id => !((j[id]?.usd ?? 0) > 0));
}
