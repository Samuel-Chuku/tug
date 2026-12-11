'use client';
import type { ReactNode } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';

// The browser uses the public endpoint: ours has a key in it. Phantom and Solflare register themselves.
const ENDPOINT = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.devnet.solana.com';

export function Providers({ children }: { children: ReactNode }) {
  return <ConnectionProvider endpoint={ENDPOINT} config={{ commitment: 'confirmed' }}><WalletProvider wallets={[]} autoConnect>{children}</WalletProvider></ConnectionProvider>;
}
