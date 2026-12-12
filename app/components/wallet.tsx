'use client';
import { useEffect, useRef, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { WalletReadyState, type WalletName } from '@solana/wallet-adapter-base';
import { usdc } from '../lib/market.ts';
import { useUsdc } from './hooks.ts';
import { UsdcMark } from './icons.tsx';

export function WalletButton() {
  const { wallets, wallet, publicKey, connecting, select, connect, disconnect } = useWallet();
  const { balance } = useUsdc();
  const [open, setOpen] = useState(false), [error, setError] = useState<string>(), [wanted, setWanted] = useState<WalletName>();
  const box = useRef<HTMLDivElement>(null);
  const installed = wallets.filter(w => w.readyState === WalletReadyState.Installed);

  useEffect(() => {
    if (!wanted || wallet?.adapter.name !== wanted) return;
    setWanted(undefined);
    connect().then(() => setOpen(false), () => setError('That wallet did not connect. Try again.'));
  }, [wanted, wallet, connect]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const k = publicKey?.toBase58();
  return (
    <div ref={box} style={{ position: 'relative' }}>
      {k
        ? <button type="button" className="tg-wallet-chip" aria-expanded={open} onClick={() => setOpen(!open)} title={k}>{k.slice(0, 4)}…{k.slice(-4)}{balance !== undefined && <span className="tg-wallet-usdc"><em>|</em><UsdcMark />{usdc(balance)} <span className="tg-faint">USDC</span></span>}</button>
        : <button type="button" className="tg-btn tg-btn-sm" aria-expanded={open} disabled={connecting} onClick={() => { setOpen(!open); setError(undefined); }}>{connecting ? 'Connecting…' : <>Connect<span className="tg-hide-xs"> wallet</span></>}</button>}
      <span className="tg-network"><i aria-hidden="true" />Solana Devnet</span>
      {open && (
        <div className="tg-card tg-wallet-menu">
          {k
            ? <button type="button" className="tg-btn tg-btn-2 tg-btn-sm" onClick={() => { void disconnect(); setOpen(false); }}>Disconnect</button>
            : installed.length
              ? installed.map(w => <button key={w.adapter.name} type="button" className="tg-btn tg-btn-2 tg-btn-sm" onClick={() => { setError(undefined); select(w.adapter.name); setWanted(w.adapter.name); }}>{w.adapter.name}</button>)
              : <p className="tg-small tg-muted">No Solana wallet found. Install <a href="https://phantom.com/download" target="_blank" rel="noreferrer">Phantom</a> or <a href="https://solflare.com/download" target="_blank" rel="noreferrer">Solflare</a>, then reload.</p>}
          {error && <p role="alert" className="tg-small">{error}</p>}
        </div>
      )}
    </div>
  );
}
