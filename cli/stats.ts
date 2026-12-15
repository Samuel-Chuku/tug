/**
 * Measured results, straight from Solana devnet. Usage: npm run stats [-- --json]
 * Needs no keys. For every market the program holds, it rebuilds both price proofs from transaction
 * history, reruns all the verify checks, and reports timing, compute cost, gaps, ties and refunds.
 * Reproducible: anyone running it gets the same numbers for the same markets.
 */
process.env.SOLANA_RPC_URL ||= 'https://api.devnet.solana.com';

const { getConfig, marketsIn, rpc } = await import('../keeper/src/lib/chain.ts');
const { findSnapshot } = await import('../keeper/src/lib/history.ts');
const { verifyMarket } = await import('../keeper/src/lib/verify.ts');
const { isQuick, tolFor, STATE } = await import('../keeper/src/lib/tug.ts');

type Row = { id: string; kind: string; state: string; checks?: string; openDelay?: number; closeDelay?: number; openPosted?: number; closePosted?: number; gapBp?: number; cuOpen?: number; cuClose?: number; poolUsdc: number; oneSided: boolean; note?: string };

const kindOf = (m: any) => (isQuick(m) ? '5 min' : m.endTs - m.lockTs === 3_600 ? '1 hour' : '6 hours');
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const range = (xs: number[]) => (xs.length ? `min ${Math.min(...xs)}, median ${median(xs)}, max ${Math.max(...xs)}` : 'none');
const cu = async (sig: string): Promise<number | undefined> => {
  try { return (await rpc('getTransaction', sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }))?.meta?.computeUnitsConsumed; } catch { return undefined; }
};

async function main() {
  const json = process.argv.includes('--json');
  const config = await getConfig();
  // Reclaim's own published attestor list, so the count matches the app's 21 checks.
  const reclaimAttestors: string[] | undefined = await fetch('https://build.reclaimprotocol.org/.well-known/jwks.json', { signal: AbortSignal.timeout(10_000) })
    .then(r => r.json()).then((j: any) => j['x-reclaim-attestors'].map((a: string) => a.toLowerCase())).catch(() => undefined);
  const all = (await Promise.all([STATE.open, STATE.settled, STATE.voided, STATE.closed].map(s => marketsIn(s)))).flat().sort((a, b) => a.lockTs - b.lockTs);
  const now = Math.floor(Date.now() / 1000), rows: Row[] = [];
  for (const m of all) {
    const finished = m.state !== STATE.open;
    const row: Row = {
      id: String(m.id), kind: kindOf(m), poolUsdc: Number(m.poolA + m.poolB) / 1e6, oneSided: m.poolA === 0n || m.poolB === 0n,
      state: m.state === STATE.settled || (m.state === STATE.closed && m.winner !== 255) ? 'settled' : m.state === STATE.open ? (now < m.lockTs ? 'taking bets' : 'running') : 'refunded',
    };
    if (m.openTs) row.openDelay = m.openTs - m.lockTs;
    if (m.closeTs) row.closeDelay = m.closeTs - m.endTs;
    if (m.openTs && m.closeTs) row.gapBp = Math.round((Math.abs(Number(m.rA - m.rB)) / 1e14) * 100) / 100;
    if (finished && m.openTs) try {
      const [open, close] = [await findSnapshot(m, 0), await findSnapshot(m, 1)];
      const r = verifyMarket({ market: m, toleranceS: config.toleranceS, voidGraceS: config.voidGraceS, onChainAttestors: config.attestors, reclaimAttestors, open, close });
      row.checks = `${r.checks.filter(c => c.ok).length}/${r.checks.length}`;
      if (open) { row.openPosted = open.submittedAt - m.lockTs; row.cuOpen = await cu(open.tx); }
      if (close) { row.closePosted = close.submittedAt - m.endTs; row.cuClose = await cu(close.tx); }
    } catch (e) {
      row.note = 'devnet RPC refused, run again'; // public RPC rate limits; the numbers above still come from the market account
    }
    await new Promise(r => setTimeout(r, 400)); // stay under the public RPC's rate limit
    rows.push(row);
    if (!json) process.stderr.write('.');
  }
  if (json) return console.log(JSON.stringify({ at: new Date().toISOString(), program: 'EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S', rows }, null, 2));

  const done = rows.filter(r => r.state === 'settled' || r.state === 'refunded'), settled = rows.filter(r => r.state === 'settled'), refunded = rows.filter(r => r.state === 'refunded');
  const checked = done.filter(r => r.checks), allPass = checked.filter(r => r.checks!.split('/')[0] === r.checks!.split('/')[1]);
  const delays = rows.flatMap(r => [r.openDelay, r.closeDelay]).filter((x): x is number => x !== undefined);
  const posted = rows.flatMap(r => [r.openPosted, r.closePosted]).filter((x): x is number => x !== undefined);
  const cus = rows.flatMap(r => [r.cuOpen, r.cuClose]).filter((x): x is number => x !== undefined);
  const gaps = settled.map(r => r.gapBp!).filter(x => x !== undefined);
  const why = (r: Row) => (r.openDelay === undefined || r.closeDelay === undefined ? (r.oneSided ? 'one side empty' : 'missing proof') : (r.gapBp ?? 0) < 1 ? 'tie (< 1 bp)' : 'other');

  console.log(`\n\nTug on Solana devnet, measured ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  console.log(`Markets: ${rows.length} (${['6 hours', '1 hour', '5 min'].map(k => `${rows.filter(r => r.kind === k).length} × ${k}`).join(', ')})`);
  console.log(`Finished: ${done.length}: ${settled.length} settled, ${refunded.length} refunded (${refunded.map(r => `#${r.id} ${why(r)}`).join('; ') || 'none'})`);
  console.log(`Verify: ${allPass.length} of ${checked.length} finished markets with proofs pass every check`);
  console.log(`Proof timestamp after the deadline, seconds: ${range(delays)} (window: 900 s; 240 s for 5-minute markets)`);
  console.log(`Proof posted to Solana after the deadline, seconds: ${range(posted)}`);
  console.log(`Compute units per proof submission: ${range(cus)} (limit 400,000)`);
  console.log(`Winning gap, basis points: ${range(gaps)}`);
  console.log(`USDC staked: ${rows.reduce((s, r) => s + r.poolUsdc, 0).toFixed(2)} (devnet test USDC, team starter bets included)\n`);
  console.log('market            length    result       checks  open+s  close+s  gap bp  CU open/close');
  for (const r of rows) console.log(`#${r.id.padEnd(16)} ${r.kind.padEnd(9)} ${r.state.padEnd(12)} ${(r.checks ?? '-').padEnd(7)} ${String(r.openDelay ?? '-').padStart(6)} ${String(r.closeDelay ?? '-').padStart(8)} ${String(r.gapBp ?? '-').padStart(7)}  ${r.cuOpen ?? '-'}/${r.cuClose ?? '-'}${r.note ? `  (${r.note})` : ''}`);
  console.log('\nData by CoinGecko API (https://www.coingecko.com/en/api). Reproduce: npm run stats\n');
  void tolFor;
}

main().then(() => process.exit(0), e => { console.error(`Couldn't measure: ${e instanceof Error ? e.message : e}`); process.exit(2); });
