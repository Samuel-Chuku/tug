// The CoinGecko key goes in private zkFetch headers only, so it must never appear in a proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const leaks = (text, key) => /x-cg-(pro|demo)-api-key|x_cg_(pro|demo)_api_key|CG-[A-Za-z0-9]{20,}/i.test(text) || (!!key && text.includes(key));

const env = new URL('../.env.local', import.meta.url);
const key = fs.existsSync(env) ? fs.readFileSync(env, 'utf8').match(/^COINGECKO_API_KEY="?([^"\r\n]+)/m)?.[1] : undefined;

const dirs = ['../programs/tug/fixtures/', '../keeper/state/proofs/'].map(d => new URL(d, import.meta.url)).filter(d => fs.existsSync(d));
const files = dirs.flatMap(d => fs.readdirSync(d).filter(f => f.endsWith('.json')).map(f => new URL(f, d)));

test('the CoinGecko key never appears in a proof', () => {
  assert.ok(files.length > 0, 'there is at least one proof to check');
  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
    const proof = raw.proof ?? raw;
    const { parameters, context } = proof.claimData;
    for (const [name, text] of Object.entries({ parameters, context, 'whole proof': JSON.stringify(proof) }))
      // never print the text itself: on failure it would contain the key
      assert.equal(leaks(text, key), false, `key material found in ${name} of ${f.pathname.split('/').pop()}`);
  }
});

test('the leak check itself catches a planted key', () => {
  const fake = 'CG-' + 'x'.repeat(24);
  assert.equal(leaks(`{"headers":{"x-cg-pro-api-key":"${fake}"}}`), true);
  assert.equal(leaks(`{"url":"https://a/?k=${fake}"}`), true);
  assert.equal(leaks('{"note":"secret123"}', 'secret123'), true);
});
