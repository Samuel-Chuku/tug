'use client';
/** Verify, as an audit report (components.md §14). Runs every check in the visitor's browser against Solana devnet. */
import { useEffect, useState } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import { percent } from '../lib/market.ts';
import type { Market } from '../lib/tug.ts';
import { groupChecks, type Check as Row, type verifyInBrowser } from '../lib/verify.ts';
import { configPda } from '../lib/tug.ts';
import { Check, Ext } from './icons.tsx';
import type { Proofs } from './rope.tsx';
import { Card, ProofPill, solscan } from './ui.tsx';

type Result = Awaited<ReturnType<typeof verifyInBrowser>>;
const STAGGER = 60;

/** Short labels for the report. The checks themselves are the CLI's, unchanged. */
function label(name: string): string {
  const exact: Record<string, string> = {
    'this is the proof the market recorded': 'Same proof the market recorded',
    'proof found on Solana': 'Proof found on Solana',
    'recorded by the market': 'Recorded by the market',
    'signed by an attestor the program trusts': 'Signed by a trusted attestor',
    "that attestor is on Reclaim's published list": "Attestor on Reclaim's public list",
    "the request was CoinGecko's price API, for exactly these 20 coins": 'CoinGecko price API, these 20 coins',
    'that request was fixed when the market was created': 'Request fixed when market was made',
    'prices proven within 15 minutes of the deadline': 'Prices proven within 15 min',
    'proof reached Solana within 15 minutes of the deadline': 'Posted to Solana within 15 min',
    'all 20 prices present': 'All 20 prices present',
    'Settling was right: both sides had bets, and the gap was at least 0.01%': 'Both sides bet, gap at least 0.01%',
    "Fee is within the program's 5% limit": 'Fee within the 5% limit',
  };
  if (exact[name]) return exact[name];
  // Quick tugs have a 4-minute window (design doc §4.5).
  const win = name.match(/^(prices proven|proof reached Solana) within (\d+) minutes of the deadline$/);
  if (win) return win[1] === 'prices proven' ? `Prices proven within ${win[2]} min` : `Posted to Solana within ${win[2]} min`;
  const ret = name.match(/^(.*): return matches the program's$/);
  if (ret) return `${ret[1]} return recomputed`;
  if (name.startsWith('Winner: ')) return 'Winner matches settlement';
  return name;
}
const value = (c: Row) => {
  if (!c.detail) return '';
  if (/^0x[0-9a-f]{40}$/i.test(c.detail)) return `${c.detail.slice(0, 6)}…${c.detail.slice(-4)}`;
  const s = c.detail.match(/^(-?\d+) s after$/);
  if (s) { const n = Number(s[1]); return `+${Math.floor(n / 60)}m ${n % 60}s`; }
  return c.detail.replace(/^-/, '−');
};

/** Where each check can be seen for yourself (Samuel, 12 Dec): the transaction, account or list it reads. */
function evidence(name: string, m: Market, proofs?: Proofs): { href: string; what: string; inside?: boolean } | undefined {
  const tx = (k: 'open' | 'close') => proofs?.snapshots.find(s => s.kind === k)?.tx, acct = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;
  const kind = name.startsWith('Start: ') ? 'open' : name.startsWith('End: ') ? 'close' : undefined, rest = name.replace(/^(Start|End): /, '').replace(/within \d+ minutes/, 'within 15 minutes');
  if (kind) {
    // Each proof check opens its own section of the decoded proof (Samuel, 12 Dec).
    const section: Record<string, string> = {
      'this is the proof the market recorded': 'recorded', 'signed by an attestor the program trusts': 'signer', "that attestor is on Reclaim's published list": 'reclaim',
      "the request was CoinGecko's price API, for exactly these 20 coins": 'request', 'that request was fixed when the market was created': 'hash',
      'prices proven within 15 minutes of the deadline': 'timing', 'proof reached Solana within 15 minutes of the deadline': 'timing', 'all 20 prices present': 'prices',
    };
    if (section[rest] && tx(kind)) return { href: `/m/${m.id}/proof/${kind === 'open' ? 'start' : 'final'}#${section[rest]}`, what: `this part of the ${kind === 'open' ? 'starting' : 'final'} price proof`, inside: true };
    const t = tx(kind);
    return t ? { href: solscan(t), what: `the ${kind === 'open' ? 'starting' : 'final'} price proof transaction` } : undefined;
  }
  if (/return matches the program's$/.test(name) || name.startsWith('Settling was right')) return { href: acct(m.address), what: 'the market account, which stores both returns and pools' };
  const settle = proofs?.settlement?.tx;
  return settle ? { href: solscan(settle), what: 'the settlement transaction' } : undefined;
}

export function VerifyCard({ m, proofs }: { m: Market; proofs?: Proofs }) {
  const { connection } = useConnection();
  const [busy, setBusy] = useState(false), [result, setResult] = useState<Result>(), [failed, setFailed] = useState(false), [shown, setShown] = useState(0), [at, setAt] = useState<string>(), [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!result) return setShown(0);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setShown(result.checks.length);
    setShown(0);
    const t = setInterval(() => setShown(n => (n >= result.checks.length ? (clearInterval(t), n) : n + 1)), STAGGER);
    return () => clearInterval(t);
  }, [result]);

  const run = async () => {
    setBusy(true); setFailed(false); setResult(undefined); setCopied(false);
    // The public devnet node rate-limits bursts, so one quiet retry before giving up.
    const go = async () => (await import('../lib/verify.ts')).verifyInBrowser(connection, m.id);
    try { setResult(await go().catch(async () => { await new Promise(r => setTimeout(r, 3_000)); return go(); })); setAt(new Date().toISOString().slice(11, 19) + ' UTC'); }
    catch (e) { console.error(e); setFailed(true); }
    setBusy(false);
  };
  const tx = (k: 'open' | 'close') => proofs?.snapshots.find(s => s.kind === k)?.tx;
  const copy = async () => {
    if (!result) return;
    const lines = [`Tug market #${m.id}: ${m.a.label} vs ${m.b.label}`, `Checked ${at} from Solana devnet`, ...result.checks.map(c => `${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? ` (${c.detail})` : ''}`), ...(['open', 'close'] as const).flatMap(k => (tx(k) ? [`${k === 'open' ? 'Starting' : 'Final'} prices tx: ${tx(k)}`] : [])), ...(proofs?.settlement ? [`Settle tx: ${proofs.settlement.tx}`] : []), 'Data by CoinGecko API'];
    try { await navigator.clipboard.writeText(lines.join('\n')); setCopied(true); } catch { setCopied(false); }
  };

  if (!m.openTs) {
    // No starting prices: either not taken yet, or never will be (one side empty, or the proof never came).
    const empty = m.poolA === '0' || m.poolB === '0', waiting = m.state === 0 && !empty;
    return (
      <Card icon="seal" title="Verify this result" sub={waiting ? 'Available once the starting prices are proven.' : 'There are no prices to check for this market.'}>
        <div className="tg-well tg-empty">
          <b>{waiting ? 'Nothing to check yet' : 'Nothing to check'}</b>
          <p>{waiting ? 'The starting prices are proven just after betting closes.' : empty ? 'One side had no bets, so no prices were taken. Every bet is refunded in full.' : 'The starting prices never arrived in time, so the market was voided. Every bet is refunded in full.'}</p>
        </div>
      </Card>
    );
  }

  const total = result?.checks.length ?? 0, done = !!result && shown >= total, bad = result?.checks.filter(c => !c.ok).length ?? 0;
  const winner = m.state === 1 || (m.state === 3 && m.winner !== 255) ? (m.winner === 0 ? m.a.label : m.b.label) : undefined;
  const gap = winner ? Math.abs(Number(m.rA) - Number(m.rB)) / 1e18 : 0;
  let i = 0;
  return (
    <Card icon="seal" title="Verify this result" sub="Your browser reads Solana devnet directly and re-runs every check. Nothing comes from Tug's servers."
      right={result && <><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" onClick={() => void run()} disabled={busy}>Run again</button><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" onClick={() => void copy()}>{copied ? 'Copied ✓' : 'Copy report'}</button></>}>
      {!result && (
        <div className="tg-well">
          <p className="tg-muted" style={{ marginBottom: 'var(--tg-s-3)' }}>The browser rebuilds both price proofs from Solana, checks who signed them and what they asked CoinGecko, then redoes the maths. {failed && 'Solana devnet did not answer. Try again in a moment.'}</p>
          <button type="button" className="tg-btn" onClick={() => void run()} disabled={busy}>{busy ? 'Reading proofs from Solana…' : 'Verify this result →'}</button>
          <p className="tg-note">Or run <code className="tg-mono">npm run verify -- {m.id}</code> from the repo.</p>
        </div>
      )}
      {result && (
        <div aria-live="polite">
          <div className={`tg-verdict${done ? (bad ? ' tg-verdict-fail' : ' tg-verdict-pass') : ''}`}>
            {done && !bad && <Seal />}
            {done && bad > 0 && <span className="tg-verdict-x" aria-hidden="true">✕</span>}
            <div className="tg-verdict-text">
              <b>{!done ? 'Checking…' : bad ? 'Result does not check out' : result.market.state === 0 ? 'Checks so far pass' : 'Result verified'}</b>
              {done && <span>{bad ? `${bad} of ${total} checks failed · see the marked rows` : `${total} of ${total} checks passed${winner ? ` · ${winner} won by ${percent(gap).replace('+', '')}` : ''} · checked at ${at}`}</span>}
            </div>
            <div className="tg-verdict-segs" aria-hidden="true">
              <div>{result.checks.map((c, j) => <i key={j} className={j >= shown ? '' : !done ? 'run' : bad ? (c.ok ? 'muted' : 'bad') : 'ok'} />)}</div>
              <span>{Math.min(shown, total)} / {total}</span>
            </div>
          </div>
          <div className="tg-groups">
            {groupChecks(result.checks).map(g => (
              <section key={g.title} aria-label={g.title}>
                <div className="tg-group-head"><h3 className="tg-caps">{g.title}</h3><span className="tg-mono tg-small tg-faint">{g.checks.filter(c => c.ok).length}/{g.checks.length}</span></div>
                <ul>{g.checks.map(c => {
                  const visible = i++ < shown, cls = !visible ? 'wait' : c.ok ? 'ok' : 'bad';
                  return (
                    <li key={c.name} className={`tg-check tg-check-${cls}`}>
                      <span className="tg-check-dot" aria-hidden="true">{cls === 'ok' ? <Check width={3} /> : cls === 'bad' ? '✕' : null}</span>
                      <span>{label(c.name)}<span className="tg-sr">{visible ? (c.ok ? ': passed' : ': failed') : ': checking'}</span></span>
                      <span className="tg-check-val">{visible ? value(c) : ''}</span>
                      {(() => { const e = visible && evidence((g.title === 'Starting prices' ? 'Start: ' : g.title === 'Final prices' ? 'End: ' : '') + c.name, m, proofs); return e ? <a className="tg-check-link" href={e.href} target={e.inside ? undefined : '_blank'} rel="noopener" title={`See it yourself: ${e.what}`} aria-label={`See it yourself: ${e.what}`}>{e.inside ? <svg className="tg-ext" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg> : <Ext />}</a> : <span />; })()}
                      {visible && !c.ok && c.detail && <span className="tg-check-why">Did not match: {c.detail}</span>}
                    </li>
                  );
                })}</ul>
              </section>
            ))}
          </div>
          {done && !result.reclaimListed && <p className="tg-note">Reclaim&apos;s published attestor list could not be reached, so that check was skipped.</p>}
          {done && result.market.state === 0 && <p className="tg-note">This market has not settled yet. Check again later for the full result.</p>}
          <div className="tg-well tg-trust">
            <p><b>What you still trust:</b> Reclaim&apos;s attestor signed honestly, and the keeper took each price at the moment it says. Everything else was checked here. Prices: <a className="tg-link" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a></p>
            {done && !bad && <div className="tg-row">
              {tx('open') && <ProofPill small tx={tx('open')!} label="Starting prices" />}
              {tx('close') && <ProofPill small tx={tx('close')!} label="Final prices" />}
              {proofs?.settlement && <ProofPill small tx={proofs.settlement.tx} label="Settled" />}
            </div>}
          </div>
        </div>
      )}
    </Card>
  );
}

/** 24-point rosette in lime with a check (components.md §14). Shown only when every check passed. */
function Seal() {
  const pts = Array.from({ length: 48 }, (_, k) => { const a = (Math.PI * k) / 24 - Math.PI / 2, r = k % 2 ? 24.6 : 28; return `${28 + r * Math.cos(a)},${28 + r * Math.sin(a)}`; }).join(' ');
  return (
    <svg className="tg-verdict-seal" viewBox="0 0 56 56" aria-hidden="true">
      <polygon points={pts} fill="var(--tg-proven)" />
      <circle cx="28" cy="28" r="18.5" fill="none" stroke="var(--tg-proven-ink)" strokeOpacity="0.18" strokeWidth="1.5" />
      <path d="M19 28.5l6 6 12-13" fill="none" stroke="var(--tg-proven-ink)" strokeWidth="4" strokeLinecap="square" />
    </svg>
  );
}
