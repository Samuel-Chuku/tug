/** Server only: the data a page renders with before the browser takes over. Never throws: a slow chain means the browser loads it instead. */
import { getConfig, getMarkets } from './server.ts';
import type { Config, Market } from './tug.ts';

export const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([p.catch(() => undefined), new Promise<undefined>(r => setTimeout(() => r(undefined), ms))]);

export async function initialData(): Promise<{ markets: Market[]; config: Config; now: number } | undefined> {
  const got = await withTimeout(Promise.all([getMarkets(), getConfig()]), 8_000);
  return got && { markets: got[0], config: got[1], now: Math.floor(Date.now() / 1000) };
}
