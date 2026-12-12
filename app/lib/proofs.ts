import type { Market } from './tug.ts';

type Snap = { kind: 'open' | 'close'; ts: number; attestor: string; tx: string };
export type ProofRow = { m: Market; kind: 'start' | 'final'; ts: number; after: number; attestor: string; tx: string; listed: boolean };

/** One row per accepted proof, newest first. `after` is seconds from the boundary (lock or end) to the proof's timestamp. */
export function proofRows(markets: Market[], snapshots: Record<string, Snap[]>, attestors: string[]): ProofRow[] {
  const known = new Set(attestors.map(a => a.toLowerCase())), rows: ProofRow[] = [];
  for (const m of markets) for (const s of snapshots[m.id] ?? []) {
    const boundary = s.kind === 'open' ? m.lockTs : m.endTs;
    rows.push({ m, kind: s.kind === 'open' ? 'start' : 'final', ts: s.ts, after: s.ts - boundary, attestor: s.attestor, tx: s.tx, listed: known.has(s.attestor.toLowerCase()) });
  }
  return rows.sort((a, b) => b.ts - a.ts || (a.kind === 'final' ? -1 : 1));
}

/** "+2m 14s" */
export const offset = (s: number): string => `${s < 0 ? '−' : '+'}${Math.floor(Math.abs(s) / 60)}m ${String(Math.abs(s) % 60).padStart(2, '0')}s`;
