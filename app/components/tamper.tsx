'use client';
/** "Try to tamper": edit one CoinGecko price in a copy of the proof and watch the signature check fail. In the browser, nothing sent anywhere. */
import { useEffect, useState } from 'react';
import { PublicKey } from '@solana/web3.js';
import { useConnection } from '@solana/wallet-adapter-react';
import type { Market } from '../lib/tug.ts';
import type { tamperInBrowser } from '../lib/verify.ts';
import { Card, solscan } from './ui.tsx';
import { Ext } from './icons.tsx';

type Result = Awaited<ReturnType<typeof tamperInBrowser>>;
/** A forged proof sent to the real program on devnet (keeper/src/tamper-demo.ts), refused with UnknownAttestor. */
const REFUSED_TX = 'fegEZnyfrALnsbiuL161K49v2DBupC2BWpXLGzyCFtSHRxXjGHj3AwofaKHr1emZ9hCM5iDruyMT4AnSbbiauN2';
const short = (a: string) => (/^0x[0-9a-f]{40}$/i.test(a) ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** This market's own refused forgery: a failed transaction on the market account whose logs say UnknownAttestor. */
function useRefusal(m: Market) {
  const { connection } = useConnection();
  const [tx, setTx] = useState<string>();
  useEffect(() => {
    let live = true;
    (async () => {
      const sigs = await connection.getSignaturesForAddress(new PublicKey(m.address), { limit: 100 }, 'confirmed');
      for (const s of sigs.filter(x => x.err).slice(0, 4)) {
        const t = await connection.getTransaction(s.signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
        if (t?.meta?.logMessages?.some(l => l.includes('Error Code: UnknownAttestor'))) { if (live) setTx(s.signature); return; }
      }
    })().catch(() => {});
    return () => { live = false; };
  }, [connection, m.address]);
  return tx;
}

export function TamperCard({ m }: { m: Market }) {
  const { connection } = useConnection(), own = useRefusal(m);
  const [busy, setBusy] = useState(false), [r, setR] = useState<Result>(), [error, setError] = useState<string>();
  const run = async () => {
    setBusy(true); setError(undefined);
    const go = async () => (await import('../lib/verify.ts')).tamperInBrowser(connection, m.id);
    try { setR(await go().catch(async () => { await new Promise(r => setTimeout(r, 3_000)); return go(); })); }
    catch (e) { setError(e instanceof Error ? e.message : 'Solana devnet did not answer. Try again.'); }
    setBusy(false);
  };
  const sig = r?.report.checks.find(c => c.name === 'Start: signed by an attestor the program trusts');
  return (
    <Card icon="seal" title="Try to tamper" sub="Change one CoinGecko price by 1% in a copy of the starting-price proof, then rerun the checks in your browser.">
      {!r && (
        <div className="tg-well">
          <button type="button" className="tg-btn tg-btn-2" onClick={() => void run()} disabled={busy}>{busy ? 'Reading the proof from Solana…' : 'Change a price by 1% →'}</button>
          {error && <p className="tg-error tg-small" role="alert">{error}</p>}
        </div>
      )}
      {r && (
        <div aria-live="polite" className="tg-tamper">
          <p className="tg-mono tg-small"><b>{r.coin}</b>: {r.before} → <b>{r.after}</b> USD</p>
          <ul>
            <li className="tg-check tg-check-bad">
              <span className="tg-check-dot" aria-hidden="true">✕</span>
              <span>Signed by a trusted attestor<span className="tg-sr">: failed</span></span>
              <span className="tg-check-val">{short(sig?.detail ?? r.signer.forged)}</span>
              <span />
              <span className="tg-check-why">The attestor signed the original bytes. The edited proof recovers to {short(r.signer.forged)}, not the real signer {short(r.signer.real)}, so the Tug program would refuse it.</span>
            </li>
          </ul>
          <p className="tg-small tg-muted">{r.report.checks.filter(c => !c.ok).length} of {r.report.checks.length} starting-price checks fail on the edited copy. Your browser did this; nothing was sent. Prices: Data by CoinGecko API.</p>
          <div className="tg-refused">
            <span className="tg-refused-x" aria-hidden="true">✕</span>
            <div>
              <b>Refused on Solana: UnknownAttestor</b>
              <p className="tg-small">{own
                ? <>The keeper sent a forged copy of this market&apos;s proof to the Tug program. The program refused it.</>
                : <>A proof forged exactly like this was sent to the Tug program on devnet (market #202612152). The program refused it.</>}</p>
              <a className="tg-btn tg-btn-2 tg-btn-sm" href={solscan(own ?? REFUSED_TX)} target="_blank" rel="noopener">Failed transaction on Solscan <Ext /></a>
            </div>
          </div>
          <button type="button" className="tg-btn tg-btn-2 tg-btn-sm" onClick={() => setR(undefined)}>Reset</button>
        </div>
      )}
    </Card>
  );
}
