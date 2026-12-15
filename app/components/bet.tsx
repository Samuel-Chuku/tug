'use client';
/** The bet form (components.md §10) and the claim / refund button. */
import { useState } from 'react';
import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { collectable, parseUsdc, previewPayout, stakeProblem, usdc } from '../lib/market.ts';
import { claimIx, createAtaIx, enterIx, refundIx, type Config, type Market, type Position } from '../lib/tug.ts';
import { useSend, useUsdc } from './hooks.ts';
import { clock, hhmm } from './rope.tsx';
import { TxRegion } from './tx.tsx';
import { Badge, Card } from './ui.tsx';

const ENTRY_S = 6 * 3600, SEGS = 24;
const openWallet = () => (document.querySelector('.tg-top-right button[aria-expanded]') as HTMLButtonElement | null)?.click();

/** `racing`: the market shown beside this card on the home page, when it isn't the one taking bets. */
export function BetCard({ m, config, position, now, onChange, racing }: { m?: Market; config: Config; position?: Position; now: number; onChange(): void; racing?: Market }) {
  if (!m) return (
    <Card order={2} icon="bet" title="Your bet" sub="No market is taking bets right now">
      <div className="tg-well tg-empty"><b>Next market soon</b><p>A new market opens every 6 hours. Bets stay open until its starting prices are taken.</p></div>
    </Card>
  );
  return (
    <Card order={2} icon="bet" title="Your bet" sub={<>Betting on <Link className="tg-link" href={`/m/${m.id}`}>market #{m.id}</Link></>}>
      <div className="tg-bet-for" aria-label={`This bet is for market ${m.id}: ${m.a.label} versus ${m.b.label}`}>
        <span className="tg-caps tg-faint">This bet is for</span>
        <b className="tg-bet-duel"><Badge side={0} />{m.a.label}<span className="tg-faint tg-small">vs</span>{m.b.label}<Badge side={1} /></b>
        <span className="tg-mono tg-small tg-muted">#{m.id} · races {hhmm(m.lockTs).slice(0, 5)}–{hhmm(m.endTs)}</span>
        {racing && racing.id !== m.id && <span className="tg-small tg-muted">Not the race shown on this page: {racing.a.label} vs {racing.b.label} (#{racing.id}) stopped taking bets at {hhmm(racing.lockTs)}.</span>}
      </div>
      <Countdown m={m} now={now} />
      <BetForm m={m} config={config} position={position} onChange={onChange} />
    </Card>
  );
}

function Countdown({ m, now }: { m: Market; now: number }) {
  const left = m.lockTs - now, done = Math.min(SEGS, Math.max(0, Math.floor(((ENTRY_S - left) / ENTRY_S) * SEGS)));
  return (
    <div>
      <p className="tg-caps tg-faint">Bets close in</p>
      <p className="tg-clock-digits" aria-live="off">{clock(left)}</p>
      <div className="tg-segs" aria-hidden="true">{Array.from({ length: SEGS }, (_, i) => <i key={i} className={i < done ? 'done' : i === done ? 'now' : ''} />)}</div>
      <p className="tg-mono tg-small tg-faint">Closes {hhmm(m.lockTs)} · final prices {hhmm(m.endTs)}</p>
    </div>
  );
}

function BetForm({ m, config, position, onChange }: { m: Market; config: Config; position?: Position; onChange(): void }) {
  const { publicKey } = useWallet(), { balance, reload } = useUsdc(), { state, send, reset, busy } = useSend();
  const [side, setSide] = useState<0 | 1>(position?.side ?? 0), [amount, setAmount] = useState('10'), [problem, setProblem] = useState<string>();
  const pick = position?.side ?? side, typed = parseUsdc(amount), already = BigInt(position?.amount ?? 0), label = (n: number) => (n === 0 ? m.a.label : m.b.label);
  const back = typed ? previewPayout(m, pick, already, typed, config.feeBps) : undefined;
  const room = BigInt(config.maxStake) - already, max = balance === undefined ? room : balance < room ? balance : room;
  const place = async () => {
    const why = stakeProblem(amount, config, balance, already);
    setProblem(why);
    if (why || !publicKey) return;
    if (await send([createAtaIx(publicKey), enterIx(publicKey, new PublicKey(m.address), pick, typed!)])) { void reload(); onChange(); }
  };
  if (config.paused) return <div className="tg-well tg-form-gap tg-empty"><b>New bets are paused</b><p>Claims and refunds still work.</p></div>;
  return (
    <form onSubmit={e => { e.preventDefault(); void place(); }}>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <legend className="tg-sr">Pick a side and an amount</legend>
        <div className="tg-side-btns">
          {([0, 1] as const).map(n => (
            <button key={n} type="button" className={`tg-btn tg-btn-${n === 0 ? 'a' : 'b'}`} aria-pressed={pick === n} disabled={!!position && position.side !== n} onClick={() => setSide(n)}>
              <Badge side={n} /><span title={`Back ${label(n)}`}>Back {label(n)}</span>
            </button>
          ))}
        </div>
        {position && <p className="tg-note">One side per market. You backed {label(position.side)} with {usdc(position.amount)} USDC; you can add to it.</p>}
        <label className="tg-input" aria-invalid={!!problem}>
          <span className="tg-sr">Amount in USDC</span>
          <input inputMode="decimal" autoComplete="off" value={amount} aria-describedby={`help-${m.id}`} onChange={e => { setAmount(e.target.value); setProblem(undefined); reset(); }} />
          <span className="tg-caps tg-faint">USDC</span>
        </label>
        <div className="tg-quick">
          {['5', '10', '25'].map(v => <button key={v} type="button" aria-pressed={amount === v} onClick={() => { setAmount(v); setProblem(undefined); }}>{v}</button>)}
          <button type="button" aria-pressed={!!publicKey && amount === usdc(max).replace(/,/g, '')} disabled={!publicKey || max <= 0n} onClick={() => { setAmount(usdc(max).replace(/,/g, '')); setProblem(undefined); }}>MAX</button>
        </div>
        <p id={`help-${m.id}`} className="tg-note" role={problem ? 'alert' : undefined}>{problem ?? (balance === undefined ? `Bets from ${usdc(config.minStake)} to ${usdc(config.maxStake)} USDC.` : `You have ${usdc(balance)} devnet USDC.`)}</p>
        <div className="tg-well tg-payout">
          <div><span>If {label(pick)} wins, you get</span><b>{back !== undefined ? `${usdc(back)} USDC` : 'Your stake back, until the other side has bets'}</b></div>
          <div><span>Your bet{already ? ' in total' : ''}</span><b>{usdc(already + (typed ?? 0n))} USDC</b></div>
          <p className="tg-note">{back !== undefined ? `At current pools, after the ${config.feeBps / 100}% fee. It changes as others bet.` : `If nobody bets on ${label(1 - pick)}, everyone is refunded.`}</p>
        </div>
        <div className="tg-form-gap">
          {publicKey
            ? <button type="submit" className="tg-btn tg-btn-full" disabled={busy}>{state.status === 'signing' ? 'Waiting for wallet…' : state.status === 'confirming' ? 'Confirming…' : `Place ${typed ? usdc(typed) : ''} USDC bet`}</button>
            : <button type="button" className="tg-btn tg-btn-full" onClick={openWallet}>Connect wallet</button>}
          <TxRegion state={state} done={`Bet placed: ${typed ? usdc(typed) : ''} USDC on ${label(pick)}.`} retry={() => void place()} />
        </div>
      </fieldset>
    </form>
  );
}

/** Claim or refund, for a finished market. Nothing when there is nothing to collect. */
export function CollectButton({ m, position, onChange, small }: { m: Market; position: Position; onChange(): void; small?: boolean }) {
  const { publicKey } = useWallet(), { state, send, busy } = useSend(), due = collectable(m, position);
  if (!publicKey || (!due && state.status === 'idle')) return null;
  const go = async () => { if (due && (await send([createAtaIx(publicKey), (due.kind === 'claim' ? claimIx : refundIx)(publicKey, new PublicKey(m.address))]))) onChange(); };
  return (
    <div>
      {due && <button type="button" className={`tg-btn${due.kind === 'refund' ? ' tg-btn-2' : ''}${small ? ' tg-btn-sm' : ''}`} disabled={busy} onClick={() => void go()}>
        {state.status === 'signing' ? 'Waiting for wallet…' : state.status === 'confirming' ? 'Confirming…' : `${due.kind === 'claim' ? 'Claim' : 'Refund'} ${usdc(due.amount)}`}
      </button>}
      {!small && <TxRegion state={state} done="Sent to your wallet." retry={() => void go()} />}
      {small && state.status === 'done' && <span className="tg-small tg-muted">Claimed ✓</span>}
      {small && state.status === 'failed' && <span className="tg-small tg-muted" role="alert">{state.message}</span>}
    </div>
  );
}
