'use client';
import { useEffect, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { WalletReadyState, type WalletName } from '@solana/wallet-adapter-base';

export function WalletButton() {
  const { wallets, wallet, publicKey, connecting, select, connect, disconnect } = useWallet();
  const [open, setOpen] = useState(false), [error, setError] = useState<string>(), [wanted, setWanted] = useState<WalletName>();
  const installed = wallets.filter(w => w.readyState === WalletReadyState.Installed);

  useEffect(() => {
    if (!wanted || wallet?.adapter.name !== wanted) return;
    setWanted(undefined);
    connect().then(() => setOpen(false), () => setError('That wallet did not connect. Try again.'));
  }, [wanted, wallet, connect]);

  if (publicKey) {
    const k = publicKey.toBase58();
    return <div><span title={k}>{k.slice(0, 4)}…{k.slice(-4)}</span> <button type="button" onClick={() => void disconnect()}>Disconnect</button></div>;
  }
  return (
    <div>
      <button type="button" aria-expanded={open} disabled={connecting} onClick={() => { setOpen(!open); setError(undefined); }}>{connecting ? 'Connecting…' : 'Connect wallet'}</button>
      {open && (installed.length
        ? <ul>{installed.map(w => <li key={w.adapter.name}><button type="button" onClick={() => { setError(undefined); select(w.adapter.name); setWanted(w.adapter.name); }}>{w.adapter.name}</button></li>)}</ul>
        : <p>No Solana wallet found. Install <a href="https://phantom.com/download" target="_blank" rel="noreferrer">Phantom</a> or <a href="https://solflare.com/download" target="_blank" rel="noreferrer">Solflare</a>, then reload.</p>)}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
