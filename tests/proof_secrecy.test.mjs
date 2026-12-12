// The CoinGecko key goes in private zkFetch headers only, so it must never appear in a proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { realProof, realProofError } from './real-proof.mjs';

const leaks = (text, key) => /x-cg-(pro|demo)-api-key|x_cg_(pro|demo)_api_key|CG-[A-Za-z0-9]{20,}/i.test(text) || (!!key && text.includes(key));

const env = new URL('../.env.local', import.meta.url);
const key = fs.existsSync(env) ? fs.readFileSync(env, 'utf8').match(/^COINGECKO_API_KEY="?([^"\r\n]+)/m)?.[1] : undefined;

// Proofs to check: the real one published on devnet (read from Solana when the test runs),
// and any proofs a local keeper has saved. The repo keeps no copy of CoinGecko data.
const saved = new URL('../keeper/state/proofs/', import.meta.url);
const local = fs.existsSync(saved) ? fs.readdirSync(saved).filter(f => f.endsWith('.json')).map(f => {
  const raw = JSON.parse(fs.readFileSync(new URL(f, saved), 'utf8')), proof = raw.proof ?? raw;
  return { name: f, parameters: proof.claimData.parameters, context: proof.claimData.context, whole: JSON.stringify(proof) };
}) : [];

test('the CoinGecko key never appears in a proof', async tc => {
  const real = await realProof(), proofs = [...local];
  if (real) proofs.push({ name: 'the devnet proof of market #202612113', parameters: real.claim.parameters, context: real.claim.context, whole: JSON.stringify(real.claim) });
  if (!proofs.length) return tc.skip(`no proof to check: devnet unreachable (${realProofError}) and no keeper proofs saved locally`);
  for (const p of proofs)
    for (const [part, text] of Object.entries({ parameters: p.parameters, context: p.context, 'whole proof': p.whole }))
      // never print the text itself: on failure it would contain the key
      assert.equal(leaks(text, key), false, `key material found in ${part} of ${p.name}`);
});

test('the leak check itself catches a planted key', () => {
  const fake = 'CG-' + 'x'.repeat(24);
  assert.equal(leaks(`{"headers":{"x-cg-pro-api-key":"${fake}"}}`), true);
  assert.equal(leaks(`{"url":"https://a/?k=${fake}"}`), true);
  assert.equal(leaks('{"note":"secret123"}', 'secret123'), true);
});
