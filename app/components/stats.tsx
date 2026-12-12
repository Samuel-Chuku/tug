'use client';
/** Stat tiles (components.md §8): today's pool, markets settled, results anyone can verify, the next deadline. No lime here. */
import Link from 'next/link';
import { usdc } from '../lib/market.ts';
import type { Market } from '../lib/tug.ts';
import { Icon, type IconName } from './icons.tsx';
import { clock } from './rope.tsx';

export function Tile({ icon, value, label, href }: { icon: IconName; value: string; label: string; href?: string }) {
  const body = <><Icon name={icon} /><div><b className="tg-stat-v">{value}</b><span className="tg-stat-l">{label}</span></div></>;
  return href ? <Link href={href} className="tg-card tg-stat">{body}</Link> : <div className="tg-card tg-stat">{body}</div>;
}

export function StatTiles({ markets, live, open, now }: { markets: Market[]; live?: Market; open?: Market; now: number }) {
  const shown = live ?? open, settled = markets.filter(m => (m.state === 1 || m.state === 3) && m.winner !== 255), refunded = markets.filter(m => m.state === 2 || (m.state === 3 && m.winner === 255));
  const checkable = settled.filter(m => m.openTs && m.closeTs).length;
  return (
    <div className="tg-stats" aria-label="Tug at a glance">
      <Tile icon="pool" value={shown ? usdc(BigInt(shown.poolA) + BigInt(shown.poolB)) : '0.00'} label={`USDC in ${live ? "today's" : 'the next'} pool`} />
      <Tile icon="flag" value={String(settled.length)} label={`markets settled · ${refunded.length} refunded`} href="/#past-markets" />
      <Tile icon="seal" value={`${checkable} / ${settled.length}`} label="results anyone can verify" href="/#past-markets" />
      <Tile icon="clock" value={live ? clock(live.endTs - now) : open ? clock(open.lockTs - now) : '--:--:--'} label={live ? 'until final prices' : 'until bets close'} />
    </div>
  );
}
