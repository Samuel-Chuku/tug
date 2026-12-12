'use client';
/** The proof viewer (Samuel, 12 Dec): one proof decoded in the browser, with a section for each thing Verify checks. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useConnection } from '@solana/wallet-adapter-react';
import { configPda } from '../lib/tug.ts';
import type { inspectProof } from '../lib/verify.ts';
import { Ext } from './icons.tsx';
import { Badge, Card, ProofPill, short, solscan } from './ui.tsx';

type Info = Awaited<ReturnType<typeof inspectProof>>;
const utc = (t: number) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
const after = (s: number) => `${s < 0 ? '−' : '+'}${Math.floor(Math.abs(s) / 60)}m ${Math.abs(s) % 60}s`;
const acct = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;

function Section({ id, title, ok, children }: { id: string; title: string; ok?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} className="tg-proof-sec">
      <h3 className="tg-row"><span className={`tg-check-dot ${ok === false ? 'is-bad' : 'is-ok'}`} aria-hidden="true">{ok === false ? '✕' : '✓'}</span><span>{title}</span><a className="tg-check-link" href={`#${id}`} aria-label={`Link to ${title}`}>#</a></h3>
      <div className="tg-proof-body">{children}</div>
    </section>
  );
}
const Row = ({ k, children }: { k: string; children: React.ReactNode }) => <div className="tg-kv"><span>{k}</span><span>{children}</span></div>;

export function ProofView({ id, kind }: { id: string; kind: 0 | 1 }) {
  const { connection } = useConnection();
  const [info, setInfo] = useState<Info>(), [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try { const r = await (await import('../lib/verify.ts')).inspectProof(connection, id, kind); if (live) setInfo(r); }
      catch (e) { console.error(e); if (live) setFailed(true); }
    })();
    return () => { live = false; };
  }, [connection, id, kind]);
  // Jump to the section in the link once the page has content.
  useEffect(() => { if (info && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [info]);

  const name = kind ? 'Final prices' : 'Starting prices';
  const head = (sub: React.ReactNode) => <Card icon="seal" title={`${name} proof · market #${id}`} sub={sub} right={<Link className="tg-btn tg-btn-2 tg-btn-sm" href={`/m/${id}#verify`}>Back to Verify</Link>}><span /></Card>;
  if (failed) return head(<span className="tg-error">Couldn&apos;t read this proof from Solana devnet. Reload to try again.</span>);
  if (!info) return head('Reading the proof from Solana devnet in your browser…');
  if (!('snap' in info) || !info.snap) return head('This market has no recorded proof of that kind yet.');
  const { market: m, snap, signer, trusted, onReclaim, request, context, requestHash, hashMatches, expectedRequest, prices, deadline, toleranceS } = info;
  const c = snap.claim, took = c.timestampS - deadline, posted = snap.submittedAt - deadline, inside = (s: number) => s >= 0 && s <= toleranceS;
  const coins = [...m.a.ids.map((cid, i) => ({ cid, side: 0 as const, w: m.a.weights[i] })), ...m.b.ids.map((cid, i) => ({ cid, side: 1 as const, w: m.b.weights[i] }))];
  return (
    <>
      <Card icon="seal" title={`${name} proof · market #${id}`} sub={`${m.a.label} vs ${m.b.label}. Decoded in your browser from Solana devnet; nothing comes from Tug's servers.`}
        right={<Link className="tg-btn tg-btn-2 tg-btn-sm" href={`/m/${id}#verify`}>Back to Verify</Link>}>
        <div className="tg-row" style={{ gap: 'var(--tg-s-3)' }}>
          <ProofPill tx={snap.tx} label={`${name} proven on Solana`} />
          <span className="tg-small tg-muted">The proof was rebuilt from the buffer writes in Solana&apos;s transaction history, then matched to the one the market recorded.</span>
        </div>
      </Card>
      <Card icon="list" title="What the proof says" sub="Each section matches a check in Verify.">
        <Section id="recorded" title="Same proof the market recorded" ok={c.timestampS === (kind ? m.closeTs : m.openTs)}>
          <Row k="Proof timestamp">{c.timestampS}</Row>
          <Row k="Timestamp the market stored">{kind ? m.closeTs : m.openTs} <a className="tg-link" href={acct(m.address)} target="_blank" rel="noopener">market account <Ext /></a></Row>
          <Row k="Submitted in">{short(snap.tx)} <a className="tg-link" href={solscan(snap.tx)} target="_blank" rel="noopener">Solscan <Ext /></a></Row>
        </Section>
        <Section id="signer" title="Signed by a trusted attestor" ok={trusted}>
          <Row k="Signer recovered from the signature"><code className="tg-mono">{signer}</code></Row>
          <Row k="Trusted by the program">{trusted ? 'Yes, it is in the program config' : 'No'} <a className="tg-link" href={acct(configPda().toBase58())} target="_blank" rel="noopener">program config <Ext /></a></Row>
          <Row k="Signature"><code className="tg-mono tg-break">{c.signature}</code></Row>
        </Section>
        <Section id="reclaim" title="Attestor on Reclaim's public list" ok={onReclaim !== false}>
          <Row k="On Reclaim's published list">{onReclaim === undefined ? 'The list could not be reached just now' : onReclaim ? 'Yes' : 'No'} <a className="tg-link" href="https://build.reclaimprotocol.org/.well-known/jwks.json" target="_blank" rel="noopener">the list <Ext /></a></Row>
        </Section>
        <Section id="request" title="CoinGecko price API, these 20 coins" ok={expectedRequest}>
          <p className="tg-small tg-muted">The exact request the attestor made. The API key was a private header, so it never appears here.</p>
          <pre className="tg-pre">{JSON.stringify(request, null, 2)}</pre>
        </Section>
        <Section id="hash" title="Request fixed when the market was made" ok={hashMatches}>
          <Row k="Keccak-256 of the request"><code className="tg-mono tg-break">{requestHash}</code></Row>
          <Row k="Hash stored at creation"><code className="tg-mono tg-break">0x{m.paramsHash}</code> <a className="tg-link" href={acct(m.address)} target="_blank" rel="noopener">market account <Ext /></a></Row>
        </Section>
        <Section id="timing" title="Proven and posted within 15 minutes" ok={inside(took) && inside(posted)}>
          <Row k={kind ? 'Market ended' : 'Betting closed'}>{utc(deadline)}</Row>
          <Row k="Prices proven at">{utc(c.timestampS)} <span className="tg-faint">({after(took)})</span></Row>
          <Row k="Posted to Solana at">{utc(snap.submittedAt)} <span className="tg-faint">({after(posted)})</span> <a className="tg-link" href={solscan(snap.tx)} target="_blank" rel="noopener">Solscan <Ext /></a></Row>
        </Section>
        <Section id="prices" title="All 20 prices present" ok={coins.every(x => prices.has(x.cid))}>
          <table className="tg-table">
            <thead><tr><th className="tg-caps">Side</th><th className="tg-caps">Coin</th><th className="tg-caps">Weight</th><th className="tg-caps">Proven price (USD)</th></tr></thead>
            <tbody>{coins.map(x => <tr key={x.cid}><td><Badge side={x.side} /></td><td className="tg-mono">{x.cid}</td><td className="tg-mono">{(x.w / 100).toFixed(1)}%</td><td className="tg-mono">{prices.get(x.cid) ?? 'missing'}</td></tr>)}</tbody>
          </table>
          <p className="tg-note">Prices exactly as CoinGecko returned them, at full precision. Data by CoinGecko API.</p>
        </Section>
        <Section id="raw" title="The full proof context">
          <details><summary className="tg-small">Show the raw context the attestor signed</summary><pre className="tg-pre">{JSON.stringify(context, null, 2)}</pre></details>
        </Section>
      </Card>
    </>
  );
}
