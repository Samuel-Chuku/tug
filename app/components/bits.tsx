import type { TxState } from './hooks.ts';

export const solscan = (tx: string) => `https://solscan.io/tx/${tx}?cluster=devnet`;

/** Goes next to every price. */
export const Attribution = () => <p><a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a></p>;

export function TxStatus({ state, done }: { state: TxState; done: string }) {
  if (state.status === 'idle') return null;
  return (
    <p role="status">
      {state.status === 'signing' && 'Approve it in your wallet.'}
      {state.status === 'confirming' && 'Confirming on Solana…'}
      {state.status === 'done' && done}
      {state.status === 'failed' && state.message}
      {state.tx && <> <a href={solscan(state.tx)} target="_blank" rel="noreferrer">View transaction</a></>}
    </p>
  );
}
