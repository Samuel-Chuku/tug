'use client';
import { useEffect, useState } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import type { Market } from '../lib/tug.ts';
import { groupChecks, type verifyInBrowser } from '../lib/verify.ts';

type Result = Awaited<ReturnType<typeof verifyInBrowser>>;

/** Rechecks this market in the visitor's browser. */
export function Verify({ market: m }: { market: Market }) {
  const { connection } = useConnection();
  const [busy, setBusy] = useState(false), [result, setResult] = useState<Result>(), [failed, setFailed] = useState(false), [shown, setShown] = useState(0);
  // Reveal the checks one by one, a fifth of a second apart; everything at once for people who prefer less motion.
  useEffect(() => {
    if (!result) return setShown(0);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setShown(result.checks.length);
    setShown(0);
    const t = setInterval(() => setShown(n => (n >= result.checks.length ? (clearInterval(t), n) : n + 1)), 200);
    return () => clearInterval(t);
  }, [result]);
  if (!m.openTs && m.state === 0) return <p>You can verify this market once its starting prices are in.</p>;
  const bad = result?.checks.filter(c => !c.ok).length ?? 0;
  return (
    <section aria-label="Verify">
      <h3>Verify it yourself</h3>
      <p>Your browser reads the price proofs from Solana and redoes the maths, without asking our server.</p>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setFailed(false); setResult(undefined);
        try { setResult(await (await import('../lib/verify.ts')).verifyInBrowser(connection, m.id)); }
        catch (e) { console.error(e); setFailed(true); }
        setBusy(false);
      }}>{busy ? 'Checking…' : result ? 'Check again' : 'Verify this market'}</button>
      <div role="status">
        {busy && <p>Reading proofs from Solana. This takes a few seconds.</p>}
        {failed && <p>Solana devnet did not answer. Try again in a moment.</p>}
        {result && (() => {
          let i = 0;
          const done = shown >= result.checks.length;
          return (
            <>
              {groupChecks(result.checks).map(g => (
                <section key={g.title} aria-label={g.title}>
                  <h4>{g.title}</h4>
                  <ul>{g.checks.map(c => (i++ < shown ? <li key={c.name} data-ok={c.ok}><strong>{c.ok ? 'PASS' : 'FAIL'}</strong> {c.name}{c.detail && !c.detail.startsWith('0x') && ` (${c.detail})`}</li> : null))}</ul>
                </section>
              ))}
              {done && <p data-verdict={bad ? 'fail' : 'pass'}><strong>{bad ? `${bad} of ${result.checks.length} checks failed.` : `All ${result.checks.length} checks ${result.market.state === 0 ? 'so far ' : ''}pass.`}</strong></p>}
              {done && !result.reclaimListed && <p>Reclaim&apos;s published attestor list could not be reached, so that check was skipped.</p>}
              {done && result.market.state === 0 && <p>This market has not settled yet. Check again later for the full result.</p>}
              {done && <p>You still rely on Reclaim&apos;s attestor, and on Tug&apos;s keeper for the exact moment it took each snapshot. Prices: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a></p>}
            </>
          );
        })()}
      </div>
      <p>Or run <code>npm run verify -- {m.id}</code> from the repo.</p>
    </section>
  );
}
