/** Monthly zkFetch counter. The free plan allows 100; the keeper stops at 95 (quick tugs, design doc §4.5). */
import fs from 'node:fs';
import path from 'node:path';

export const CAP = 95, WARN = 80;
export type Budget = { used(): number; spend(n: number): number; available(): boolean };

export function fileBudget(file: string, month = () => new Date().toISOString().slice(0, 7)): Budget {
  const read = (): Record<string, number> => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
  const used = () => read()[month()] ?? 0;
  return {
    used,
    available: () => used() < CAP,
    spend(n) {
      const all = read(), total = (all[month()] ?? 0) + n;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify({ ...all, [month()]: total }));
      fs.renameSync(file + '.tmp', file);
      return total;
    },
  };
}
