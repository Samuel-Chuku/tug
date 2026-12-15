'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { Transaction, type TransactionInstruction } from '@solana/web3.js';
import { ataPda } from '../lib/tug.ts';
import { cancelled } from '../lib/errors.ts';

/** Polls a JSON route. Keeps the last good data if a refresh fails. */
export function useApi<T>(url: string | undefined, everyMs: number, initial?: T) {
  const [data, setData] = useState<T | undefined>(initial), [error, setError] = useState<string>();
  const current = useRef(url), first = useRef(true);
  const load = useCallback(async () => {
    if (!url) return;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }), j = await r.json();
      if (current.current !== url) return;
      if (!r.ok) throw new Error(j.error);
      setData(j); setError(undefined);
    } catch (e) { if (current.current === url) setError(e instanceof Error && e.name === 'Error' ? e.message : 'Could not load. Retrying.'); }
  }, [url]);
  useEffect(() => {
    current.current = url;
    // Server-rendered data stays on screen until the first refresh replaces it.
    if (!(first.current && initial !== undefined)) setData(undefined);
    first.current = false;
    setError(undefined);
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, everyMs);
    return () => clearInterval(t);
  }, [url, load, everyMs]);
  return { data, error, reload: load };
}

/** Seconds since 1970, ticking. 0 until the page is running in a browser, so the server and browser agree. */
export function useNow(initial = 0): number {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    tick();
    const t = setInterval(tick, 1_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The connected wallet's devnet USDC, in base units. 0 if it has no USDC account. */
export function useUsdc() {
  const { connection } = useConnection(), { publicKey } = useWallet();
  const [balance, setBalance] = useState<bigint>();
  const load = useCallback(async () => {
    if (!publicKey) return setBalance(undefined);
    try { setBalance(BigInt((await connection.getTokenAccountBalance(ataPda(publicKey), 'confirmed')).value.amount)); }
    catch (e) { setBalance(/could not find account/i.test(String(e)) ? 0n : undefined); }
  }, [connection, publicKey]);
  useEffect(() => {
    void load();
    // The judge faucet announces new test money, so every balance on screen refreshes.
    const again = () => void load();
    window.addEventListener('tg-funds', again);
    return () => window.removeEventListener('tg-funds', again);
  }, [load]);
  return { balance, reload: load };
}

const REASONS: Record<string, string> = {
  EntriesClosed: 'Bet not placed. Betting on this market has closed, so your USDC never left your wallet.', WrongSide: 'You already have a bet on the other side.', BadStake: 'That amount is outside the limits.',
  Paused: 'New bets are paused.', AlreadyClaimed: 'You have already collected this.', NotWinner: 'This bet did not win.',
};
function explain(e: any): string {
  const text = `${e?.message ?? e} ${(e?.logs ?? e?.error?.logs ?? []).join(' ')}`;
  const code = text.match(/Error Code: (\w+)/)?.[1];
  if (code) return REASONS[code] ?? `The program refused this (${code}).`;
  if (/reject|denied|cancel/i.test(text)) return 'You cancelled in your wallet. Nothing was sent.';
  if (/insufficient lamports|no record of a prior credit|insufficient funds for (fee|rent)/i.test(text)) return 'Nothing was sent. You need a little devnet SOL for fees: use the SOL faucet link at the top.';
  if (/insufficient funds/i.test(text)) return 'Nothing was sent. You do not have enough devnet USDC: use the USDC faucet link at the top.';
  return 'That did not go through, and nothing was sent. Check that your wallet is set to devnet, then try again.';
}

/** `cancelled`: the user said no in their wallet (shown as a warning, not an error). */
export type TxState = { status: 'idle' | 'signing' | 'confirming' | 'done' | 'failed'; message?: string; tx?: string; cancelled?: boolean };

/** Signs, sends and confirms. Simulates first, so most mistakes are explained before the wallet opens. */
export function useSend() {
  const { connection } = useConnection(), { publicKey, sendTransaction } = useWallet();
  const [state, setState] = useState<TxState>({ status: 'idle' });
  const send = useCallback(async (ixs: TransactionInstruction[]): Promise<boolean> => {
    if (!publicKey) return false;
    let tx: string | undefined;
    try {
      setState({ status: 'signing' });
      const latest = await connection.getLatestBlockhash('confirmed');
      const t = new Transaction({ feePayer: publicKey, ...latest }).add(...ixs);
      const sim = await connection.simulateTransaction(t);
      if (sim.value.err) throw { message: JSON.stringify(sim.value.err), logs: sim.value.logs ?? [] };
      tx = await sendTransaction(t, connection, { preflightCommitment: 'confirmed' });
      setState({ status: 'confirming', tx });
      const { value } = await connection.confirmTransaction({ signature: tx, ...latest }, 'confirmed');
      if (value.err) throw new Error(JSON.stringify(value.err));
      setState({ status: 'done', tx });
      return true;
    } catch (e) {
      console.error(e);
      setState({ status: 'failed', message: explain(e), tx, cancelled: cancelled(e) });
      return false;
    }
  }, [connection, publicKey, sendTransaction]);
  return { state, send, reset: () => setState({ status: 'idle' }), busy: state.status === 'signing' || state.status === 'confirming' };
}
