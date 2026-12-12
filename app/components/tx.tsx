'use client';
/** Transaction state, inline under the button that started it (components.md §12). Never a toast. */
import type { TxState } from './hooks.ts';
import { Ext } from './icons.tsx';
import { solscan } from './ui.tsx';

export function TxRegion({ state, done, retry }: { state: TxState; done: string; retry?: () => void }) {
  if (state.status === 'idle') return null;
  const link = state.tx && <a className="tg-link" href={solscan(state.tx)} target="_blank" rel="noopener">View transaction <Ext /></a>;
  const kind = state.status === 'done' ? 'done' : state.status === 'failed' ? (state.cancelled ? 'warn' : 'fail') : 'wait';
  return (
    <div className={`tg-tx tg-tx-${kind}`} role={kind === 'fail' ? 'alert' : 'status'}>
      <span>
        {state.status === 'signing' && 'Approve in your wallet.'}
        {state.status === 'confirming' && 'Confirming on Solana devnet…'}
        {state.status === 'done' && `✓ ${done}`}
        {state.status === 'failed' && <><b className="tg-tx-head">{state.cancelled ? 'Cancelled' : 'Not sent'}</b>{state.message}</>}
      </span>
      {link}
      {state.status === 'failed' && retry && <button type="button" className="tg-btn tg-btn-2 tg-btn-sm" onClick={retry}>Try again</button>}
    </div>
  );
}
