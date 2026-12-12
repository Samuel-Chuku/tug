/** Shared pieces of the Tug design system: card, chips, side badge, proof pill (components.md §2–3). */
import type { CSSProperties, ReactNode } from 'react';
import { Check, Ext, Icon, type IconName } from './icons.tsx';

export const solscan = (tx: string) => `https://solscan.io/tx/${tx}?cluster=devnet`;
export const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

export function Card({ icon, title, sub, right, children, id, label, order }: { icon: IconName; title: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; id?: string; label?: string; order?: number }) {
  return (
    <section className="tg-card" id={id} aria-label={label} style={order ? ({ '--tg-order': order } as CSSProperties) : undefined}>
      <header className="tg-card-head">
        <Icon name={icon} />
        <div style={{ minWidth: 0 }}>
          <h2 className="tg-card-title">{title}</h2>
          {sub && <p className="tg-card-sub">{sub}</p>}
        </div>
        {right && <div className="tg-card-head-right">{right}</div>}
      </header>
      <div className="tg-card-body">{children}</div>
    </section>
  );
}

export const Badge = ({ side }: { side: 0 | 1 }) => <span className={`tg-badge tg-badge-${side === 0 ? 'a' : 'b'}`} aria-hidden="true">{side === 0 ? 'A' : 'B'}</span>;

export const Chip = ({ kind, children }: { kind: 'live' | 'clock' | 'est' | 'proving' | 'void' | 'open'; children: ReactNode }) =>
  kind === 'void' || kind === 'proving'
    ? <span className={`tg-chip tg-chip-${kind}`}><span>{children}</span></span>
    : <span className={`tg-chip tg-chip-${kind}`}>{children}</span>;

/** "The verified thing": a link to the transaction that proved it. Never rendered without a real signature. */
export function ProofPill({ tx, label = 'Proven on Solana', small }: { tx: string; label?: string; small?: boolean }) {
  return (
    <a className={`tg-pill${small ? ' tg-pill-sm' : ''}`} href={solscan(tx)} target="_blank" rel="noopener" title="Open the transaction that proved this on Solscan" aria-label={`${label}. Open transaction ${short(tx)} on Solscan`}>
      <span className="tg-pill-seal"><Check /></span>
      <span className="tg-pill-label">{label}</span>
      <span className="tg-pill-tx">{short(tx)} <i><Ext /></i></span>
    </a>
  );
}

/** Goes next to every price region. */
export const Attribution = () => <a className="tg-link" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a>;
