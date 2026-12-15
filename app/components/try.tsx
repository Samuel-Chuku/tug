'use client';
/** Judge mode (design doc §4.5): one click makes a browser test wallet, funds it, and opens the quick-tug picker. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { DUELS } from '../../keeper/src/duels.ts';
import { isQuick, type Market } from '../lib/tug.ts';
import { clock } from './rope.tsx';
import { TestWalletName } from './test-wallet.ts';
import { ProjectLinks } from './links.tsx';

type Step = 'idle' | 'wallet' | 'funding' | 'pick' | 'starting';

/** Markets whose result is proven: settled with both price proofs on Solana. */
export const provenCount = (ms: Market[]) => ms.filter(m => (m.state === 1 || (m.state === 3 && m.winner !== 255)) && m.openTs && m.closeTs).length;

/** Home page band: the claim, the proof count, and the way in for judges. */
export function Hero({ markets }: { markets: Market[]; now: number }) {
  const n = provenCount(markets);
  return (
    <section className="tg-card tg-hero" aria-labelledby="hero-title">
      <div className="tg-hero-main">
        <h1 id="hero-title" className="tg-hero-title">AI coins or memecoins? Pick a side, settled by CoinGecko.</h1>
        <p className="tg-hero-sub">Two baskets of real coins race. The better one takes the pool. Every price is a proven CoinGecko response, checked on Solana.</p>
        {n > 0 && <p className="tg-hero-live"><span className="tg-live-dot" aria-hidden="true" /> {n} markets settled · every result passes 21 public checks</p>}
      </div>
      <div className="tg-hero-act">
        <Link className="tg-btn tg-btn-hero" href="/try?start=1">Try a 5-minute tug, no wallet</Link>
        <p className="tg-small tg-muted">A funded test wallet in this browser, devnet money. Or use Phantom or Solflare from the top bar.</p>
        <ProjectLinks />
      </div>
    </section>
  );
}

const post = async (url: string, body: object) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  return { ok: r.ok, j: await r.json().catch(() => ({})) };
};

/** /try: get a funded test wallet, pick a match-up, go. */
export function TryFlow({ markets, now, limit }: { markets: Market[]; now: number; limit: number }) {
  const { select, wallet, publicKey, connect } = useWallet();
  const router = useRouter();
  const [step, setStep] = useState<Step>('idle'), [error, setError] = useState<string>(), [note, setNote] = useState<string>(), [busy, setBusy] = useState<number>();
  const usingTest = wallet?.adapter.name === TestWalletName;
  const quick = markets.filter(isQuick), entering = quick.filter(m => m.state === 0 && now < m.lockTs - 20).sort((a, b) => a.lockTs - b.lockTs);
  const left = Math.max(0, limit - quick.filter(m => m.lockTs > now - 86_400).length);

  const start = () => { setError(undefined); setNote(undefined); if (!usingTest) select(TestWalletName); setStep('wallet'); };
  // Arriving from the home button starts straight away.
  useEffect(() => { if (new URLSearchParams(window.location.search).get('start') === '1' && step === 'idle') start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (step !== 'wallet' || !usingTest) return;
    if (!publicKey) { const t = setTimeout(() => connect().catch(() => { setError('The test wallet could not start in this browser. Try another browser, or use Phantom.'); setStep('idle'); }), 50); return () => clearTimeout(t); }
    setStep('funding');
    void (async () => {
      try {
        const { ok, j } = await post('/api/faucet', { address: publicKey.toBase58() });
        if (!ok) throw new Error(j.error ?? 'Test money could not be sent.');
        setNote(j.already ? 'Your test wallet already has test money.' : `Your test wallet got ${(Number(j.usdc) / 1e6).toFixed(2)} test USDC and a little SOL for fees.`);
        window.dispatchEvent(new Event('tg-funds'));
        setStep('pick');
      } catch (e) { setError(e instanceof Error && e.name !== 'TimeoutError' ? e.message : 'The faucet took too long. Try again.'); setStep('idle'); }
    })();
  }, [step, usingTest, publicKey, connect]);

  const pick = async (duel: number) => {
    setBusy(duel); setError(undefined);
    try {
      const { ok, j } = await post('/api/quick-tug', { duel });
      if (ok) return router.push(`/m/${j.id}`);
      setError(j.error ?? 'The quick tug could not be started. Nothing was charged.');
    } catch { setError('Starting took too long. Nothing was charged. Try again.'); }
    setBusy(undefined);
  };

  const steps = [['Get test money', 'A wallet is made in this browser and funded with devnet USDC and SOL.'], ['Pick and bet', 'Choose a match-up and back a side. Betting is open for 2 minutes.'], ['Claim and check', 'After a 5-minute race, claim if you won, then Verify and Try to tamper.']];
  const at = step === 'pick' ? 1 : step === 'idle' ? 0 : 0;
  return (
    <>
      <section className="tg-card tg-try" aria-labelledby="try-title">
        <div className="tg-try-head">
          <div>
            <h1 id="try-title" className="tg-hero-title">Try Tug in about 12 minutes</h1>
            <p className="tg-hero-sub">A real market on Solana devnet, with real CoinGecko prices proven on-chain. Only the money is test money.</p>
          </div>
          <span className="tg-chip tg-chip-clock">{left} of {limit} left today</span>
        </div>
        <ol className="tg-try-steps">
          {steps.map(([t, d], i) => <li key={t} className={i < at ? 'done' : i === at ? 'now' : ''}><b><span>{i + 1}</span>{t}</b><p>{d}</p></li>)}
        </ol>
        {step === 'idle' && <button type="button" className="tg-btn tg-btn-hero" onClick={start}>Get a test wallet and start</button>}
        {(step === 'wallet' || step === 'funding') && <p className="tg-well tg-small" role="status">{step === 'wallet' ? 'Making your test wallet…' : 'Sending test USDC and SOL to your test wallet…'}</p>}
        {note && <p className="tg-small">✓ {note}</p>}
        {error && <p className="tg-error" role="alert">{error}</p>}
      </section>

      {step === 'pick' && entering.length > 0 && (
        <section className="tg-card tg-try-join" aria-label="Taking bets now">
          <b className="tg-caps">Taking bets now</b>
          {entering.map(m => <Link key={m.id} className="tg-btn tg-btn-2 tg-btn-sm" href={`/m/${m.id}`}>Join {m.a.label} vs {m.b.label} · {clock(m.lockTs - now).slice(3)} left</Link>)}
        </section>
      )}

      {step === 'pick' && (
        <section className="tg-card tg-try-pick" aria-labelledby="pick-title">
          <h2 id="pick-title" className="tg-card-title">Pick a match-up</h2>
          <div className="tg-duels">
            {DUELS.map((d, i) => (
              <div key={i} className="tg-duel">
                <span className="tg-duel-side"><span className="tg-badge tg-badge-a" aria-hidden="true">A</span>{d.a.label}</span>
                <span className="tg-duel-vs">vs</span>
                <span className="tg-duel-side"><span className="tg-badge tg-badge-b" aria-hidden="true">B</span>{d.b.label}</span>
                <button type="button" className="tg-btn tg-btn-sm" disabled={busy !== undefined || left === 0} onClick={() => void pick(i)}>{busy === i ? 'Starting…' : 'Start'}</button>
              </div>
            ))}
          </div>
          <p className="tg-small tg-muted">Each side is 10 coins from a CoinGecko category, weighted by market cap. Real markets run 6 hours. Data by CoinGecko API.</p>
        </section>
      )}
    </>
  );
}

/** Top of a quick tug's page: where it is in its 7 minutes, and what to do next. */
export function QuickStatus({ m, now, onAnother }: { m: Market; now: number; onAnother?: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const duel = Number(BigInt(m.id) % 100n);
  const another = async () => {
    setBusy(true); setError(undefined);
    try {
      const r = await fetch('/api/quick-tug', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ duel }), signal: AbortSignal.timeout(60_000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && !j.join) throw new Error(j.error ?? 'Could not start another.');
      onAnother?.(); router.push(`/m/${j.id ?? j.join}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start another.'); }
    setBusy(false);
  };
  const tie = m.state !== 0 && m.state !== 1 && m.winner === 255 && m.openTs && m.closeTs && m.poolA !== '0' && m.poolB !== '0';
  const voided = m.state === 2 || (m.state === 3 && m.winner === 255);
  const settled = m.state === 1 || (m.state === 3 && m.winner !== 255);
  const step = now < m.lockTs ? 0 : now < m.endTs ? 1 : 2;
  const text = voided
    ? tie ? 'Prices barely moved, so everyone got their money back.'
      : m.poolA === '0' || m.poolB === '0' ? 'Only one side had bets, so everyone got their money back.'
      : 'A price proof did not arrive in time, so everyone got their money back.'
    : settled ? `${m.winner === 0 ? m.a.label : m.b.label} won. Winners can claim below, then check the result with Verify.`
    : now < m.lockTs ? `Betting closes in ${clock(m.lockTs - now).slice(3)}. Back a side below.`
    : !m.openTs ? 'Betting closed. Proving the starting prices on Solana…'
    : now < m.endTs ? `Race on. Final prices in ${clock(m.endTs - now).slice(3)}.`
    : 'Race over. Proving the final prices and settling… (about 4 minutes)';
  return (
    <section className="tg-card tg-quick" aria-label="Quick tug">
      <ol className="tg-quick-steps">
        {['Bet (2 min)', 'Race (5 min)', 'Claim and Verify'].map((s, i) => <li key={s} aria-current={!voided && !settled && i === step ? 'step' : undefined} className={settled || voided || i < step ? 'done' : ''}>{s}</li>)}
      </ol>
      <p className="tg-quick-text" role="status">{text}</p>
      {(voided || settled) && <button type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={busy} onClick={() => void another()}>{busy ? 'Starting…' : 'Start another'}</button>}
      {error && <p className="tg-error tg-small" role="alert">{error}</p>}
      <p className="tg-small tg-muted">Quick tug: a 5-minute demo market. Real markets run 6 hours. Devnet test money.</p>
    </section>
  );
}
