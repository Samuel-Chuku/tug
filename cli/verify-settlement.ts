/**
 * Check a Tug market yourself. Usage: npm run verify -- <market id> [--tamper]
 * --tamper shows a failure: it raises one CoinGecko price by 1% in a copy of the starting proof, so the signature check must FAIL.
 * Needs no keys: everything comes from Solana devnet and Reclaim's public attestor list.
 */
process.env.SOLANA_RPC_URL ||= 'https://api.devnet.solana.com';

const { getConfig, getMarket } = await import('../keeper/src/lib/chain.ts');
const { findSnapshot } = await import('../keeper/src/lib/history.ts');
const { percent, verifyMarket } = await import('../keeper/src/lib/verify.ts');

const ATTRIBUTION = 'Data by CoinGecko API (https://www.coingecko.com/en/api)';
const STATES = ['open', 'settled', 'voided (refunded)', 'closed'];
const tty = process.stdout.isTTY, paint = (n: number, s: string) => (tty ? `\x1b[${n}m${s}\x1b[0m` : s);
const when = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

async function reclaimList(): Promise<string[] | undefined> {
  try {
    const r = await fetch('https://build.reclaimprotocol.org/.well-known/jwks.json', { signal: AbortSignal.timeout(10_000) });
    return ((await r.json()) as any)['x-reclaim-attestors'].map((a: string) => a.toLowerCase());
  } catch {
    return undefined;
  }
}

async function main(): Promise<number> {
  const id = process.argv[2];
  if (!/^\d{1,18}$/.test(id ?? '')) { console.error('Usage: npm run verify -- <market id>, for example 202612114'); return 2; }
  const m = await getMarket(BigInt(id));
  if (!m) { console.error(`There is no market #${id}.`); return 2; }

  console.log(`\nTug market #${id}: ${m.a.label} vs ${m.b.label}`);
  console.log(`${when(m.lockTs)} to ${when(m.endTs)}, ${STATES[m.state] ?? 'unknown'}`);
  console.log(`Pools: ${m.a.label} ${Number(m.poolA) / 1e6} USDC, ${m.b.label} ${Number(m.poolB) / 1e6} USDC\n`);

  const [config, reclaimAttestors, close] = [await getConfig(), await reclaimList(), await findSnapshot(m, 1)];
  let open = await findSnapshot(m, 0);
  if (process.argv.includes('--tamper') && open) {
    // Edit one price in a copy of the proof. The attestor signed the original bytes, so the signer recovered from the copy changes.
    const coin = m.a.ids[0], ctx = JSON.parse(open.claim.context), body: string = ctx.extractedParameters.body;
    const before = body.match(new RegExp(`"${coin}":\\{"usd":([^{}]+)\\}`))?.[1];
    if (before) {
      const after = String(Number(before) * 1.01);
      ctx.extractedParameters.body = body.replace(`"${coin}":{"usd":${before}}`, `"${coin}":{"usd":${after}}`);
      open = { ...open, claim: { ...open.claim, context: JSON.stringify(ctx) } };
      console.log(paint(33, `TAMPERED COPY: ${coin} changed from $${before} to $${after} in the starting proof. Expect FAIL.\n`));
    }
  }
  const r = verifyMarket({ market: m, toleranceS: config.toleranceS, voidGraceS: config.voidGraceS, onChainAttestors: config.attestors, reclaimAttestors, open, close });

  if (r.prices.some(p => p.open)) {
    for (const [side, from, ret] of [[m.a, 0, r.rA], [m.b, 10, r.rB]] as const) {
      console.log(paint(1, side.label) + (ret === undefined ? '' : `  ${percent(ret)}`));
      r.prices.slice(from, from + 10).forEach((p, i) => console.log(`  ${p.id.padEnd(28)} ${(side.weights[i] / 100).toFixed(2).padStart(6)}%  $${p.open ?? '?'}${p.close ? ` -> $${p.close}` : ''}`));
    }
    console.log(`${ATTRIBUTION}\n`);
  }

  for (const c of r.checks) console.log(`${c.ok ? paint(32, 'PASS') : paint(31, 'FAIL')}  ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
  if (!reclaimAttestors) console.log(`${paint(33, 'SKIP')}  Reclaim's published attestor list could not be reached`);
  for (const [name, s] of [['Start', open], ['End', close]] as const) if (s) console.log(`\n${name} proof: https://explorer.solana.com/tx/${s.tx}?cluster=devnet`);

  const failed = r.checks.filter(c => !c.ok).length;
  if (failed) { console.log(paint(31, `\n${failed} of ${r.checks.length} checks FAILED.`)); return 1; }
  if (m.state === 0) console.log(`\n${r.checks.length ? `All ${r.checks.length} checks so far pass. ` : ''}This market hasn't settled yet, so run this again later.`);
  else console.log(paint(32, `\nAll ${r.checks.length} checks pass.`));
  console.log("You still rely on Reclaim's attestor, and on Tug's keeper for the exact moment it took each snapshot.\n");
  return 0;
}

main().then(c => process.exit(c), e => { console.error(`Couldn't check this market: ${e instanceof Error ? e.message : e}`); process.exit(2); });
