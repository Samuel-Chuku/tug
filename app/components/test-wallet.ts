'use client';
/**
 * The judge "test wallet" (design doc §4.5): a devnet keypair made in this browser and kept in localStorage.
 * It is a normal wallet-adapter wallet, so betting, claiming and Verify work exactly as with Phantom.
 * Devnet test money only. Clearing site data loses it.
 */
import { BaseSignerWalletAdapter, isVersionedTransaction, WalletNotConnectedError, WalletReadyState, type WalletName } from '@solana/wallet-adapter-base';
import { Keypair, type Transaction, type TransactionVersion, type VersionedTransaction } from '@solana/web3.js';

export const TestWalletName = 'Test wallet' as WalletName<'Test wallet'>;
const KEY = 'tg-test-wallet';
const ICON = 'data:image/svg+xml;base64,' + (typeof btoa === 'function' ? btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#121A23"/><path d="M5 12h14" stroke="#EDF1F5" stroke-width="2.5"/></svg>') : '');

export class TestWalletAdapter extends BaseSignerWalletAdapter<'Test wallet'> {
  name = TestWalletName;
  url = 'https://tug-nine.vercel.app';
  icon = ICON;
  supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set(['legacy', 0] as const);
  private kp: Keypair | null = null;
  private busy = false;

  get connecting() { return this.busy; }
  get publicKey() { return this.kp?.publicKey ?? null; }
  get readyState() { return typeof window === 'undefined' ? WalletReadyState.Unsupported : WalletReadyState.Loadable; }

  async connect(): Promise<void> {
    // Already made: announce it again, in case the provider started listening after the first time.
    if (this.kp) return void this.emit('connect', this.kp.publicKey);
    this.busy = true;
    try {
      let kp: Keypair;
      const saved = localStorage.getItem(KEY);
      if (saved) kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved)));
      else { kp = Keypair.generate(); localStorage.setItem(KEY, JSON.stringify(Array.from(kp.secretKey))); }
      this.kp = kp;
      this.emit('connect', kp.publicKey);
    } finally {
      this.busy = false;
    }
  }

  async disconnect(): Promise<void> {
    this.kp = null;
    this.emit('disconnect');
  }

  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (!this.kp) throw new WalletNotConnectedError();
    if (isVersionedTransaction(tx)) tx.sign([this.kp]);
    else tx.partialSign(this.kp);
    return tx;
  }
}
