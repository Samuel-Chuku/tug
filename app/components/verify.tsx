'use client';
import { useState } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import type { Market } from '../lib/tug.ts';
import type { verifyInBrowser } from '../lib/verify.ts';

type Result = Awaited<ReturnType<typeof verifyInBrowser>>;

/** Rechecks this market in the visitor's browser. */
export function Verify({ market: m }: { market: Market }) {
  const { connection } = useConnection();
  const [busy, setBusy] = useState(false), [result, setResult] = useState<Result>(), [failed, setFailed] = useState(false);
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
        {result && (
          <>
            <p>{bad ? `${bad} of ${result.checks.length} checks failed.` : `All ${result.checks.length} checks ${result.market.state === 0 ? 'so far ' : ''}pass.`}</p>
            <ul>{result.checks.map(c => <li key={c.name}><strong>{c.ok ? 'PASS' : 'FAIL'}</strong> {c.name}{c.detail && !c.detail.startsWith('0x') && ` (${c.detail})`}</li>)}</ul>
            {!result.reclaimListed && <p>Reclaim&apos;s published attestor list could not be reached, so that check was skipped.</p>}
            {result.market.state === 0 && <p>This market has not settled yet. Check again later for the full result.</p>}
            <p>You still rely on Reclaim&apos;s attestor, and on Tug&apos;s keeper for the exact moment it took each snapshot. Prices: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a></p>
          </>
        )}
      </div>
      <p>Or run <code>npm run verify -- {m.id}</code> from the repo.</p>
    </section>
  );
}
