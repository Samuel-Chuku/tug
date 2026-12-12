'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { collectable, countdown, parseUsdc, payoutPerUsdc, previewPayout, percent, phase, PHASE_TEXT, returns, rope, stakeProblem, usdc } from '../lib/market.ts';
import type { Prices, Snapshot } from '../lib/server.ts';
import { claimIx, createAtaIx, enterIx, refundIx, type Config, type Market, type Position } from '../lib/tug.ts';
import { Attribution, solscan, TxStatus } from './bits.tsx';
import { useApi, useNow, useSend, useUsdc } from './hooks.ts';
import { Verify } from './verify.tsx';

type Props = { market: Market; config: Config; position?: Position; onChange(): void; detail?: boolean };

export function MarketView({ market: m, config, position, onChange, detail }: Props) {
  const now = useNow(), at = phase(m, now, config.toleranceS);
  const { data: prices, error } = useApi<Prices>(`/api/prices?market=${m.id}`, 60_000);
  const usd = Object.fromEntries(Object.values(prices?.coins ?? {}).map(c => [c.id, c.usd]));
  const r = returns(m, usd);
  const name = (i: number) => (i === 0 ? m.a.label : m.b.label);
  return (
    <article>
      <h2>{detail ? `${m.a.label} vs ${m.b.label}` : <Link href={`/m/${m.id}`}>{m.a.label} vs {m.b.label}</Link>}</h2>
      <p>
        {PHASE_TEXT[at]}
        {at === 'settled' && `. ${name(m.winner)} won`}
        {now > 0 && at === 'open' && `. Betting closes in ${countdown(m.lockTs - now)}`}
        {now > 0 && at === 'live' && `. Ends in ${countdown(m.endTs - now)}`}
      </p>
      <Rope text={rope(m, now, config.toleranceS, usd)} a={m.a.label} b={m.b.label} priced={!!prices} />
      {([[m.a, 0, r.a, m.poolA], [m.b, 1, r.b, m.poolB]] as const).map(([side, n, ret, pool]) => {
        const pays = payoutPerUsdc(m, n, config.feeBps);
        return (
          <section key={n} aria-label={side.label}>
            <h3>{side.label}</h3>
            <p>{ret === undefined ? (at === 'open' ? 'Return is measured from when betting closes' : at === 'locked' ? 'Waiting for the starting prices' : at === 'voided' || at === 'refunding' ? 'No result' : 'Return not available right now') : `${percent(ret)} ${r.final ? 'final return' : 'return so far (estimate)'}`}</p>
            <p>Total bets: {usdc(pool)} USDC.{m.state === 0 && (pays ? ` Each 1 USDC bet here pays ${pays.toFixed(2)} USDC if this side wins${at === 'open' ? '. This changes as people bet' : ''}.` : ' Needs bets on both sides, or everyone is refunded.')}</p>
            <ul>
              {side.ids.map((id, i) => {
                const c = prices?.coins[id];
                return <li key={id}>{c?.image && <img src={c.image} alt="" width={20} height={20} loading="lazy" />} {c?.name ?? id} {c?.symbol} {(side.weights[i] / 100).toFixed(1)}% of basket{c && `, $${c.usd.toLocaleString('en-US', { maximumSignificantDigits: 5 })}`}</li>;
              })}
            </ul>
          </section>
        );
      })}
      {prices && at !== 'open' && <p>Coin prices shown are current. They are not the prices used to settle.</p>}
      {prices && <Attribution />}
      {prices?.stale && <p>Prices last updated {Math.max(1, Math.round((now - prices.at / 1000) / 60))} minutes ago.</p>}
      {error && !prices && <p role="alert">{error}</p>}
      {position && <p>Your bet: {usdc(position.amount)} USDC on {name(position.side)}.</p>}
      {at === 'open' && <EnterForm market={m} config={config} position={position} onChange={onChange} />}
      {position && <Collect market={m} position={position} onChange={onChange} />}
      {detail && <Proofs market={m} />}
    </article>
  );
}

/** The tug of war, unstyled: a position from -100 (side A) to 100 (side B) and a sentence. The design draws it later. */
function Rope({ text: r, a, b, priced }: { text: ReturnType<typeof rope>; a: string; b: string; priced: boolean }) {
  return (
    <section aria-label="Rope">
      <p role="img" aria-label={r.text} data-pull={r.pull.toFixed(3)} data-slack={r.slack || undefined} data-tie={r.tie || undefined}>
        {a} ◀ {Math.round(r.pull * 100)} ▶ {b}
      </p>
      <p>{r.text}.</p>
      {r.estimate && priced && <p><a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a></p>}
    </section>
  );
}

function EnterForm({ market: m, config, position, onChange }: Props) {
  const { publicKey } = useWallet(), { balance, reload } = useUsdc(), { state, send, busy } = useSend();
  const [side, setSide] = useState<0 | 1>(position?.side ?? 0), [amount, setAmount] = useState(''), [problem, setProblem] = useState<string>();
  const pick = position?.side ?? side, typed = parseUsdc(amount), already = BigInt(position?.amount ?? 0);
  const back = typed ? previewPayout(m, pick, already, typed, config.feeBps) : undefined, label = (n: number) => (n === 0 ? m.a.label : m.b.label);
  if (config.paused) return <p>New bets are paused.</p>;
  if (!publicKey) return <p>Connect a wallet to bet.</p>;
  return (
    <form onSubmit={async e => {
      e.preventDefault();
      const why = stakeProblem(amount, config, balance, BigInt(position?.amount ?? 0));
      setProblem(why);
      if (why) return;
      if (await send([createAtaIx(publicKey), enterIx(publicKey, new PublicKey(m.address), pick, parseUsdc(amount)!)])) { setAmount(''); void reload(); onChange(); }
    }}>
      <fieldset disabled={busy}>
        <legend>Back a side</legend>
        {([[0, m.a.label], [1, m.b.label]] as const).map(([n, label]) => (
          <label key={n}><input type="radio" name={`side-${m.id}`} checked={pick === n} disabled={!!position && position.side !== n} onChange={() => setSide(n)} /> {label}</label>
        ))}
        <label>Amount in USDC <input inputMode="decimal" autoComplete="off" value={amount} aria-invalid={!!problem} aria-describedby={`help-${m.id}`} onChange={e => { setAmount(e.target.value); setProblem(undefined); }} /></label>
        <button type="submit">{busy ? 'Working…' : position ? 'Add to your bet' : 'Place bet'}</button>
      </fieldset>
      {typed !== undefined && typed > 0n && !problem && <p>{back !== undefined ? `If ${label(pick)} wins, you get about ${usdc(back)} USDC back${already ? ' for your whole bet' : ''}, at current pools. This changes as others bet.` : `If nobody bets on ${label(1 - pick)}, everyone is refunded.`}</p>}
      <p id={`help-${m.id}`} role={problem ? 'alert' : undefined}>{problem ?? (balance === undefined ? '' : `You have ${usdc(balance)} devnet USDC.`)}</p>
      <TxStatus state={state} done="Your bet is in." />
    </form>
  );
}

function Collect({ market: m, position, onChange }: { market: Market; position: Position; onChange(): void }) {
  const { publicKey } = useWallet(), { state, send, busy } = useSend(), due = collectable(m, position);
  if (!publicKey) return null;
  if (!due) return m.state === 1 && position.side !== m.winner ? <p>This bet did not win.</p> : <>{position.claimed && <p>Collected.</p>}<TxStatus state={state} done="Sent to your wallet." /></>;
  return (
    <div>
      <button type="button" disabled={busy} onClick={async () => {
        const build = due.kind === 'claim' ? claimIx : refundIx;
        if (await send([createAtaIx(publicKey), build(publicKey, new PublicKey(m.address))])) onChange();
      }}>{busy ? 'Working…' : `${due.kind === 'claim' ? 'Claim' : 'Get refund of'} ${usdc(due.amount)} USDC`}</button>
      <TxStatus state={state} done="Sent to your wallet." />
    </div>
  );
}

function Proofs({ market: m }: { market: Market }) {
  const { data } = useApi<{ snapshots: Snapshot[] }>(`/api/snapshots?market=${m.id}`, 60_000);
  const time = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const find = (k: Snapshot['kind']) => data?.snapshots.find(s => s.kind === k);
  const proof = (k: Snapshot['kind'], ts: number) => {
    if (!ts) return 'Not yet';
    const s = find(k);
    return <>{time(ts)}{s && <>, signed by attestor <code title={s.attestor}>{s.attestor.slice(0, 8)}…{s.attestor.slice(-4)}</code>. <a href={solscan(s.tx)} target="_blank" rel="noreferrer">View proof on Solscan</a></>}</>;
  };
  return (
    <section aria-label="Timeline">
      <h3>Timeline</h3>
      <ol>
        <li>Betting closes: {time(m.lockTs)}</li>
        <li>Starting prices proven: {proof('open', m.openTs)}</li>
        <li>Market ends: {time(m.endTs)}</li>
        <li>Final prices proven: {proof('close', m.closeTs)}</li>
        <li>{m.state === 0 ? 'Settles after the final prices' : m.state === 2 ? 'Voided' : 'Settled'}</li>
      </ol>
      <Verify market={m} />
    </section>
  );
}
