/** Moves each open market along: snapshot, settle or void (design doc §6.2). */
import { errorText, log } from './lib/log.ts';
import type { Budget } from './lib/budget.ts';
import type { Proof } from './lib/proof.ts';
import { CLOSE, graceFor, isQuick, OPEN, STATE, tolFor, type Kind, type Market } from './lib/tug.ts';

/** Reclaim's clock runs at least 34 s slow. Earlier than this, a proof could be stamped before the boundary. */
export const START_DELAY = 120;
/** Don't start a proof with less time than this left to land it. */
const STOP_BEFORE_END = 60;
/** Quick markets (design doc §4.5): Reclaim's clock lags up to ~65 s (seen 15 Dec), so 80 s avoids proofs stamped before the window. */
export const QUICK_START_DELAY = 80;
const QUICK_STOP_BEFORE_END = 45;
const MAX_TRIES = 3, RETRY_AFTER = 60;

export type Config = { toleranceS: number; voidGraceS: number; attestors: string[]; treasury: string };
export type Step = { do: 'snapshot'; kind: Kind } | { do: 'settle' } | { do: 'void' } | { do: 'wait' };

/** What this market needs right now. Depends only on chain state and the time. */
export function nextStep(m: Market, now: number, c: Pick<Config, 'toleranceS' | 'voidGraceS'>): Step {
  if (m.state !== STATE.open) return { do: 'wait' };
  // With an empty side it can only refund, so don't spend quota proving its prices.
  const oneSided = now >= m.lockTs && (m.poolA === 0n || m.poolB === 0n);
  const tol = tolFor(m, c.toleranceS), quick = isQuick(m);
  if (m.openTs && m.closeTs) return now > m.endTs + tol + 5 ? { do: 'settle' } : { do: 'wait' };
  // Quick markets have a 240 s window, so they start sooner and may finish later.
  const inWindow = (t: number) => now >= t + (quick ? QUICK_START_DELAY : START_DELAY) && now <= t + tol - (quick ? QUICK_STOP_BEFORE_END : STOP_BEFORE_END);
  if (!m.openTs && !oneSided && inWindow(m.lockTs)) return { do: 'snapshot', kind: OPEN };
  if (m.openTs && !m.closeTs && !oneSided && inWindow(m.endTs)) return { do: 'snapshot', kind: CLOSE };
  const grace = graceFor(m, c.voidGraceS) + 5;
  if ((!m.openTs && now > m.lockTs + grace) || (!m.closeTs && now > m.endTs + grace)) return { do: 'void' };
  return { do: 'wait' };
}

export type SnapDeps = {
  now(): number;
  budget: Budget;
  loadProof(m: Market, kind: Kind): Proof | undefined;
  saveProof(m: Market, kind: Kind, p: Proof): void;
  fetchProof(ids: string[], message: string): Promise<Proof>;
  checkProof(p: Proof, ids: string[], window: { from: number; to: number }): Promise<void>;
  submit(m: Market, kind: Kind, p: Proof): Promise<string>;
  /** Optional: after a starting proof is accepted, show the program refusing a forged copy of it (once per market). */
  forgery?(m: Market, p: Proof): Promise<void>;
  settle(m: Market): Promise<string>;
  void(m: Market): Promise<string>;
  alert(text: string): Promise<void>;
};

export function makeSnapshotter(d: SnapDeps) {
  const tries = new Map<string, { n: number; next: number }>(), submits = new Map<string, { n: number; next: number }>();

  /** Returns true if it may try now. Spaces retries out, and gives up after three. */
  function mayTry(key: string): boolean {
    const t = tries.get(key) ?? { n: 0, next: 0 };
    if (t.n >= MAX_TRIES || d.now() < t.next) return false;
    tries.set(key, { n: t.n + 1, next: d.now() + RETRY_AFTER });
    return true;
  }

  async function snapshot(m: Market, kind: Kind, c: Config): Promise<void> {
    const name = kind === OPEN ? 'open' : 'close', key = `${m.id}-${name}`;
    const start = kind === OPEN ? m.lockTs : m.endTs, window = { from: start, to: start + tolFor(m, c.toleranceS) }, ids = [...m.a.ids, ...m.b.ids];
    let proof = d.loadProof(m, kind);
    if (proof) await d.checkProof(proof, ids, window).catch(() => { proof = undefined; });

    if (!proof) {
      if (!mayTry(key)) return;
      try {
        if (!d.budget.available()) {
          tries.set(key, { n: MAX_TRIES, next: 0 });
          return await d.alert(`Market #${m.id}: zkFetch budget is used up (${d.budget.used()} this month), so there will be no ${name} snapshot. It will void and refund.`);
        }
        proof = await d.fetchProof(ids, `tug:v1:${m.address}:${name}`);
        await d.checkProof(proof, ids, window);
        d.saveProof(m, kind, proof);
      } catch (e) {
        const last = tries.get(key)?.n === MAX_TRIES;
        return await d.alert(`Market #${m.id}: no ${name} proof (${errorText(e)}).${last ? ' That was the last try. It will void and refund.' : ' Retrying in a minute.'}`);
      }
    }

    // Submitting costs no quota, so keep at it until the window closes.
    const t = submits.get(key) ?? { n: 0, next: 0 };
    if (d.now() < t.next) return;
    try {
      const tx = await d.submit(m, kind, proof);
      tries.delete(key); submits.delete(key);
      await d.alert(`Market #${m.id}: ${name} snapshot accepted. tx ${tx}`);
      // Best effort, after the real proof: it can never delay or block settlement.
      if (kind === OPEN && d.forgery) await d.forgery(m, proof).catch(e => log('forgery_failed', { market: m.id, error: errorText(e) }));
    } catch (e) {
      submits.set(key, { n: t.n + 1, next: d.now() + 30 });
      if (t.n === 0) await d.alert(`Market #${m.id}: ${name} proof is ready but Solana refused it (${errorText(e)}). Retrying.`);
      else log('submit_failed', { market: m.id, error: errorText(e) });
    }
  }

  async function finish(m: Market, what: 'settle' | 'void'): Promise<void> {
    // Nothing expires here, so keep trying, with longer gaps.
    const key = `${m.id}-${what}`, t = tries.get(key) ?? { n: 0, next: 0 };
    if (d.now() < t.next) return;
    try {
      const tx = await d[what](m);
      tries.delete(key);
      await d.alert(`Market #${m.id}: ${what === 'settle' ? 'settled' : 'voided, everyone can get a refund'}. tx ${tx}`);
    } catch (e) {
      tries.set(key, { n: t.n + 1, next: d.now() + Math.min(1_800, 60 * 2 ** t.n) });
      if (t.n === 2) await d.alert(`Market #${m.id}: ${what} keeps failing (${errorText(e)}).`);
      else log(`${what}_failed`, { market: m.id, error: errorText(e) });
    }
  }

  return async function advance(m: Market, c: Config): Promise<Step['do']> {
    const step = nextStep(m, d.now(), c);
    if (step.do === 'snapshot') await snapshot(m, step.kind, c);
    else if (step.do !== 'wait') await finish(m, step.do);
    return step.do;
  };
}
