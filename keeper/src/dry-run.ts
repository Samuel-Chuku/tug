/** Builds every duel in the rotation without sending anything. */
import { DUELS } from './duels.ts';
import { buildDuel } from './market-maker.ts';

for (let i = 0; i < DUELS.length; i++) {
  const want = `${DUELS[i].a.label} vs ${DUELS[i].b.label}`, { a, b } = await buildDuel(i);
  console.log(`${`${a.label} vs ${b.label}` === want ? 'ok  ' : 'SKIP'} ${want}`);
  for (const s of [a, b]) console.log(`       ${s.label}: ${s.ids.map((id, j) => `${id} ${(s.weights[j] / 100).toFixed(1)}%`).join(', ')}`);
}
process.exit(0);
