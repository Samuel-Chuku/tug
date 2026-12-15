'use client';
/** "Try to tamper": edit one CoinGecko price in a copy of the proof and watch the signature check fail. In the browser, nothing sent anywhere. */
import { useState } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import type { Market } from '../lib/tug.ts';
import type { tamperInBrowser } from '../lib/verify.ts';
import { Card } from './ui.tsx';

type Result = Awaited<ReturnType<typeof tamperInBrowser>>;
const short = (a: string) => (/^0x[0-9a-f]{40}$/i.test(a) ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

export function TamperCard({ m }: { m: Market }) {
  const { connection } = useConnection();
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
          <button type="button" className="tg-btn tg-btn-2 tg-btn-sm" onClick={() => setR(undefined)}>Reset</button>
        </div>
      )}
    </Card>
  );
}
