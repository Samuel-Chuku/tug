import { env, redact } from './env.ts';

export function log(event: string, fields: Record<string, unknown> = {}): void {
  console.log(redact(JSON.stringify({ t: new Date().toISOString(), event, ...fields }, (_, v) => (typeof v === 'bigint' ? v.toString() : v))));
}

/** Log, and post to Discord if a webhook is set. Never throws. */
export async function alert(text: string): Promise<void> {
  log('alert', { text });
  const url = env.discord();
  if (!url) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: redact(text).slice(0, 1900), allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    log('discord_failed');
  }
}

export const errorText = (e: unknown): string => redact(e instanceof Error ? e.message : String(e)).slice(0, 600);
export const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
