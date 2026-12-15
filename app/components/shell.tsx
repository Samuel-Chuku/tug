'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { WalletButton } from './wallet.tsx';

export function TopBar() {
  const path = usePathname(), here = (p: string) => (path === p ? 'page' as const : undefined);
  return (
    <header className="tg-top">
      <Link href="/" className="tg-wordmark" aria-label="Tug home">TUG <i aria-hidden="true" /></Link>
      <nav className="tg-nav" aria-label="Main">
        <Link href="/" aria-current={here('/')}>Today</Link>
        <Link href="/try" aria-current={here('/try')}>Quick tug</Link>
        <Link href="/bets" aria-current={here('/bets')}>Your bets</Link>
        <Link href="/markets" aria-current={here('/markets')}>Past markets</Link>
        <Link href="/proofs" aria-current={here('/proofs')}>Proofs</Link>
        <Link href="/how-it-works" aria-current={here('/how-it-works')}>How it works</Link>
      </nav>
      <div className="tg-top-right"><ThemeControl /><WalletButton /></div>
    </header>
  );
}

function ThemeControl() {
  const [theme, setTheme] = useState<string>();
  useEffect(() => setTheme(document.documentElement.dataset.theme), []);
  const pick = (t: 'light' | 'dark') => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('tg-theme', t); } catch {}
    setTheme(t);
  };
  return (
    <div className="tg-seg" role="group" aria-label="Theme">
      {(['light', 'dark'] as const).map(t => (
        <button key={t} type="button" aria-pressed={theme === t} onClick={() => pick(t)} aria-label={`${t} theme`}>
          <span className="tg-seg-label">{t.toUpperCase()}</span><svg className="tg-seg-icon" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" />{t === 'dark' && <path d="M6 1a5 5 0 0 1 0 10z" fill="currentColor" />}</svg>
        </button>
      ))}
    </div>
  );
}
