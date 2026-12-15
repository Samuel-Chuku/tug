import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Archivo, IBM_Plex_Mono } from 'next/font/google';
import { Providers } from '../components/providers.tsx';
import { TopBar } from '../components/shell.tsx';
import { ProjectLinks } from '../components/links.tsx';
import '../styles/tokens.css';
import '../styles/app.css';

const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-archivo', display: 'swap' });
const plex = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-plex-mono', display: 'swap' });

const TITLE = 'Tug: back a crypto narrative';
const DESCRIPTION = 'Head-to-head markets on crypto narratives. Every settlement is proven from CoinGecko and checked on Solana.';
export const metadata: Metadata = {
  metadataBase: new URL('https://tug.hirving.dev'),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION, url: 'https://tug.hirving.dev', siteName: 'Tug', type: 'website' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

// Sets the theme before first paint: the saved choice, else the system setting.
const THEME = `try{var t=localStorage.getItem('tg-theme');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme='light'}`;

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} ${plex.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body>
        <Providers>
          <p className="tg-strip"><span><span className="tg-hatch-sq" aria-hidden="true" /> Devnet test money · No real funds · Team places starter bets on both sides · Get test <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">USDC</a> and <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">SOL</a></span></p>
          <TopBar />
          <main className="tg-main">{children}</main>
          <footer className="tg-footer">
            <span>Not available for real money. Unaudited devnet prototype.</span>
            <a className="tg-link" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a>
            <ProjectLinks className="tg-footer-links" />
          </footer>
        </Providers>
      </body>
    </html>
  );
}
