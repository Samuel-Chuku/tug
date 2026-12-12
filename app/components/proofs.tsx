'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { offset, proofRows, type ProofRow } from '../lib/proofs.ts';
import type { ProofList } from '../lib/server.ts';
import { useApi } from './hooks.ts';
import { useTug } from './home.tsx';
import { Check } from './icons.tsx';
import { Tile } from './stats.tsx';
import { Attribution, Badge, Card, ProofPill, short } from './ui.tsx';

const PER = 15;
const stamp = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}, ${d.toISOString().slice(11, 19)} UTC`;
};

/** /proofs: every CoinGecko price proof the program accepted, with links to the proof and its transaction. */
export function ProofsPage() {
  const tug = useTug(), list = useApi<ProofList>('/api/proofs', 60_000);
  const [kind, setKind] = useState<'all' | 'start' | 'final'>('all'), [page, setPage] = useState(0);
  const config = tug.data?.config, markets = tug.data?.markets ?? [];
  const rows = list.data && config ? proofRows(markets, list.data.snapshots, config.attestors) : undefined;
  const shown = rows?.filter(r => kind === 'all' || r.kind === kind) ?? [], pages = Math.max(1, Math.ceil(shown.length / PER)), at = Math.min(page, pages - 1);
  const settled = list.data ? Object.values(list.data.settlements).filter(s => s.kind === 'settle').length : 0;
  const signers = new Set(rows?.map(r => r.attestor.toLowerCase()));
  const window = config ? config.toleranceS / 60 : 15;

  return (
    <>
      <header className="tg-guide-head">
        <span className="tg-caps tg-muted">Proofs</span>
        <h1>Every price, proven</h1>
        <p>Each Tug market is decided by two requests to CoinGecko&apos;s API, one at lock and one 6 hours later. Reclaim signs what CoinGecko answered, and the Solana program checks that signature before it stores a single price. Every proof it has accepted is listed here.</p>
      </header>
      <div className="tg-stats" aria-label="Proofs at a glance">
        <Tile icon="seal" value={rows ? String(rows.length) : '·'} label="proofs accepted on Solana" />
        <Tile icon="chart" value={rows ? (rows.length * 20).toLocaleString('en-US') : '·'} label="CoinGecko prices proven" />
        <Tile icon="flag" value={list.data ? String(settled) : '·'} label="markets settled from proofs" href="/markets" />
        <Tile icon="list" value={rows ? String(signers.size) : '·'} label={signers.size === 1 ? 'attestor signed them' : 'attestors signed them'} />
      </div>
      <div className="tg-col">
        <Card icon="seal" title="Accepted proofs" sub={<>Newest first. Each row is one CoinGecko response for all 20 coins of a market. <Attribution /></>}
          right={<div className="tg-seg" role="group" aria-label="Which proofs">{([['ALL', 'all'], ['STARTING', 'start'], ['FINAL', 'final']] as const).map(([l, v]) => <button key={v} type="button" aria-pressed={kind === v} onClick={() => { setKind(v); setPage(0); }}>{l}</button>)}</div>}>
          {!rows && !list.error && !tug.error && <div className="tg-well" role="status"><p className="tg-muted">Reading proofs from Solana devnet…</p></div>}
          {(list.error || tug.error) && !rows && <p className="tg-error">Couldn&apos;t read the proofs from Solana devnet. Nothing is wrong with the markets. Retrying shortly.</p>}
          {rows && shown.length === 0 && <div className="tg-well tg-empty"><b>No proofs yet</b><p>The first proof lands two minutes after a market locks.</p></div>}
          {shown.length > 0 && (
            <div className="tg-scroll-x">
              <table className="tg-table tg-proofs">
                <thead className="tg-caps"><tr><th>Proof</th><th className="tg-hide-sm">Duel</th><th className="tg-hide-sm">Signed</th><th className="tg-hide-sm">Timing</th><th className="tg-hide-sm">Signer</th><th>Evidence</th></tr></thead>
                <tbody>{shown.slice(at * PER, at * PER + PER).map(r => <Row key={r.tx} r={r} window={window} />)}</tbody>
              </table>
            </div>
          )}
          {shown.length > PER && (
            <div className="tg-spread tg-past-foot">
              <span className="tg-note tg-mono">{at * PER + 1}–{Math.min(shown.length, at * PER + PER)} of {shown.length}</span>
              <span className="tg-row"><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button><button type="button" className="tg-btn tg-btn-2 tg-btn-sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button></span>
            </div>
          )}
        </Card>
        <div className="tg-pair">
          <CheckCard ids={markets.map(m => m.id)} latest={rows?.find(r => r.kind === 'final')?.m.id} />
          <Card icon="flag" title="What each proof shows">
            <ul className="tg-list tg-how">
              {[
                ['The exact request', 'The CoinGecko URL with this market\'s 20 coin ids. The program only accepts the request it stored when the market was created.'],
                ['Who signed it', 'A Reclaim attestor that saw CoinGecko\'s real answer. The program only accepts attestors listed in its settings.'],
                ['When it was made', `Within ${window} minutes after lock or the end of the market. If two proofs arrive, the earlier one wins.`],
                ['Not the API key', 'The key travels in a private header. It never appears in a proof.'],
              ].map(([t, d], i) => <li key={t}><span className="tg-num-box">{i + 1}</span><div><b>{t}</b><p>{d}</p></div></li>)}
            </ul>
            <Link className="tg-btn tg-btn-2 tg-btn-sm tg-how-more" href="/how-it-works#prices">How proofs work →</Link>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ r, window }: { r: ProofRow; window: number }) {
  const path = `/m/${r.m.id}/proof/${r.kind}`;
  return (
    <tr>
      <td><Link className="tg-link tg-proof-name" href={path}><b>{r.kind === 'start' ? 'Starting prices' : 'Final prices'}</b><span className="tg-mono tg-small">#{r.m.id}<span className="tg-show-sm">{stamp(r.ts)}</span></span></Link></td>
      <td className="tg-hide-sm"><span className="tg-row tg-nowrap"><Badge side={0} />{r.m.a.label}<span className="tg-faint tg-small">vs</span>{r.m.b.label}<Badge side={1} /></span></td>
      <td className="tg-mono tg-small tg-hide-sm">{stamp(r.ts)}</td>
      <td className="tg-mono tg-small tg-hide-sm" title={`Allowed: up to ${window} minutes after ${r.kind === 'start' ? 'lock' : 'the end'}`}>{offset(r.after)}</td>
      <td className="tg-hide-sm"><span className="tg-row tg-mono tg-small" title={r.attestor}>{short(r.attestor)}{r.listed ? <span className="tg-signer-ok" aria-label="listed in the program"><Check /></span> : <span className="tg-faint">not listed</span>}</span></td>
      <td><span className="tg-row tg-proof-ev"><Link className="tg-btn tg-btn-2 tg-btn-sm tg-hide-sm" href={path}>View proof</Link><ProofPill tx={r.tx} small label="Accepted" /></span></td>
    </tr>
  );
}

function CheckCard({ ids, latest }: { ids: string[]; latest?: string }) {
  const router = useRouter(), [id, setId] = useState(''), [bad, setBad] = useState<string>();
  const go = () => {
    const v = id.trim().replace(/^#/, '');
    if (!ids.includes(v)) return setBad(v ? `There is no market #${v}. Market ids look like ${latest ?? '202612121'}.` : 'Enter a market id.');
    router.push(`/m/${v}#verify`);
  };
  return (
    <Card icon="seal" title="Check any market" sub="Your browser rereads the proofs from Solana and runs all 21 checks.">
      <form className="tg-check-form" onSubmit={e => { e.preventDefault(); go(); }}>
        <label className="tg-input" aria-invalid={!!bad}>
          <span className="tg-caps tg-faint">#</span>
          <span className="tg-sr">Market id</span>
          <input inputMode="numeric" autoComplete="off" placeholder={latest ?? '202612121'} value={id} onChange={e => { setId(e.target.value); setBad(undefined); }} aria-describedby="check-help" />
        </label>
        <button type="submit" className="tg-btn">Verify this market →</button>
      </form>
      <p id="check-help" className={bad ? 'tg-error' : 'tg-note'} role={bad ? 'alert' : undefined}>{bad ?? 'Or from a terminal, with no keys needed:'}</p>
      {!bad && <div className="tg-well tg-eq tg-mono">npm run verify -- {latest ?? '<market id>'}</div>}
    </Card>
  );
}
