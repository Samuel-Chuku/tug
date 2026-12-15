'use client';
/** Judge mode (design doc §4.5): one click makes a browser test wallet, funds it, and opens the quick-tug picker. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { WalletReadyState } from '@solana/wallet-adapter-base';
import { DUELS } from '../../keeper/src/duels.ts';
import { isQuick, type Market } from '../lib/tug.ts';
import { clock } from './rope.tsx';
import { TestWalletName } from './test-wallet.ts';

type Step = 'idle' | 'wallet' | 'funding' | 'pick' | 'starting';

/** Markets whose result is proven: settled with both price proofs on Solana. */
export const provenCount = (ms: Market[]) => ms.filter(m => (m.state === 1 || (m.state === 3 && m.winner !== 255)) && m.openTs && m.closeTs).length;

export function Hero({ markets, now }: { markets: Market[]; now: number }) {
  const { select, wallet, publicKey, connect, wallets } = useWallet();
  const router = useRouter();
  const [step, setStep] = useState<Step>('idle'), [error, setError] = useState<string>(), [note, setNote] = useState<string>();
  const n = provenCount(markets);
  const entering = markets.filter(m => isQuick(m) && m.state === 0 && now < m.lockTs - 20);
  const usingTest = wallet?.adapter.name === TestWalletName;

  // 1. the test wallet is selected: connect it. 2. connected: fund it.
  useEffect(() => {
    if (step !== 'wallet' || !usingTest) return;
    // Let the wallet provider attach to the newly selected wallet first, then connect.
    if (!publicKey) { const t = setTimeout(() => connect().catch(() => { setError('The test wallet could not start in this browser. Try another browser, or connect Phantom.'); setStep('idle'); }), 50); return () => clearTimeout(t); }
    setStep('funding');
    void (async () => {
      try {
        const r = await fetch('/api/faucet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: publicKey.toBase58() }), signal: AbortSignal.timeout(60_000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? 'Test money could not be sent.');
        setNote(j.already ? 'Your test wallet already has test money.' : `Your test wallet got ${(Number(j.usdc) / 1e6).toFixed(2)} test USDC and a little SOL for fees.`);
        window.dispatchEvent(new Event('tg-funds'));
        setStep('pick');
      } catch (e) {
        setError(e instanceof Error && e.name !== 'TimeoutError' ? e.message : 'The faucet took too long. Try again.');
        setStep('idle');
      }
    })();
  }, [step, usingTest, publicKey, connect]);

  const start = () => {
    setError(undefined); setNote(undefined);
    if (usingTest && publicKey) return setStep('wallet');
    select(TestWalletName); setStep('wallet');
  };

  const pick = async (duel: number) => {
    setStep('starting'); setError(undefined);
    try {
      const r = await fetch('/api/quick-tug', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ duel }), signal: AbortSignal.timeout(60_000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return router.push(`/m/${j.id}`);
      if (j.join) { setError(j.error); setStep('pick'); return; }
      throw new Error(j.error ?? 'The quick tug could not be started.');
    } catch (e) {
      setError(e instanceof Error && e.name !== 'TimeoutError' ? e.message : 'Starting took too long. Nothing was charged. Try again.');
      setStep('pick');
    }
  };

  const real = wallets.find(w => w.adapter.name !== TestWalletName && w.readyState === WalletReadyState.Installed);
  const connectReal = () => {
    if (!real) return window.open('https://phantom.com/download', '_blank', 'noreferrer');
    select(real.adapter.name);
    setTimeout(() => { connect().catch(() => setError('That wallet did not connect. Set it to devnet and try again.')); }, 0);
  };

  return (
    <section className="tg-card tg-hero" aria-labelledby="hero-title">
      <div className="tg-hero-main">
        <h1 id="hero-title" className="tg-hero-title">AI coins or memecoins? Pick a side, settled by CoinGecko.</h1>
        <p className="tg-hero-sub">Two baskets of real coins race. The better basket takes the pool. Every price is a proven CoinGecko response, checked by a Solana program.</p>
        {n > 0 && <p className="tg-hero-live"><span className="tg-live-dot" aria-hidden="true" /> {n} markets settled · every result passes 21 public checks</p>}
      </div>
      <div className="tg-hero-act">
        {step === 'idle' && (
          <>
            <button type="button" className="tg-btn tg-btn-hero" onClick={start}>Try a 5-minute tug, no wallet</button>
            <p className="tg-small tg-muted">We make a test wallet in this browser and fund it with devnet test money. Or <button type="button" className="tg-linkbtn" onClick={connectReal}>connect Phantom/Solflare</button>.</p>
          </>
        )}
        {(step === 'wallet' || step === 'funding') && <p className="tg-well tg-small" role="status">{step === 'wallet' ? 'Making your test wallet…' : 'Sending test USDC and SOL to your test wallet…'}</p>}
        {(step === 'pick' || step === 'starting') && (
          <div className="tg-picker">
            {note && <p className="tg-small">{note}</p>}
            <b className="tg-caps">Pick a match-up</b>
            <div className="tg-picker-grid">
              {DUELS.map((d, i) => (
                <button key={i} type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={step === 'starting'} onClick={() => void pick(i)}>{d.a.label} <span className="tg-faint">vs</span> {d.b.label}</button>
              ))}
            </div>
            {step === 'starting' && <p className="tg-small" role="status">Creating your market on Solana…</p>}
            <p className="tg-small tg-muted">2 minutes to bet, then a 5-minute race. Real markets run 6 hours.</p>
          </div>
        )}
        {error && <p className="tg-error tg-small" role="alert">{error}</p>}
        {entering.length > 0 && step !== 'idle' && (
          <p className="tg-small">Taking bets now: {entering.map(m => <Link key={m.id} className="tg-link" href={`/m/${m.id}`}>{m.a.label} vs {m.b.label} ({clock(m.lockTs - now).slice(3)})</Link>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ' · ', x] : [x]), [])}</p>
        )}
      </div>
    </section>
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
