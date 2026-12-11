import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Providers } from '../components/providers.tsx';
import { WalletButton } from '../components/wallet.tsx';

export const metadata: Metadata = { title: 'Tug: back a crypto narrative', description: '6-hour head-to-head markets on crypto narratives, settled on Solana with proven CoinGecko prices.' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <p>Devnet only, with test money. Get <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">test USDC</a> and <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">test SOL</a>.</p>
          <header><Link href="/">Tug</Link> <WalletButton /></header>
          <main>{children}</main>
          <footer>
            <p>The Tug team places small bets on both sides of each market to get it started.</p>
            <p>Not available for real money. <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a></p>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
