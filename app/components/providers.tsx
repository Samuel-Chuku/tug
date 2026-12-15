'use client';
import { useMemo, type ReactNode } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { TestWalletAdapter } from './test-wallet.ts';

// The browser uses the public endpoint: ours has a key in it. Phantom and Solflare register themselves.
const ENDPOINT = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.devnet.solana.com';

export function Providers({ children }: { children: ReactNode }) {
  // The browser test wallet for judges (design doc §4.5). Phantom and Solflare still register themselves.
  const wallets = useMemo(() => [new TestWalletAdapter()], []);
  return <ConnectionProvider endpoint={ENDPOINT} config={{ commitment: 'confirmed' }}><WalletProvider wallets={wallets} autoConnect>{children}</WalletProvider></ConnectionProvider>;
}
