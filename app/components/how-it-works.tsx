import type { Config } from '../lib/tug.ts';

export function HowItWorks({ config }: { config?: Config }) {
  return (
    <section id="how-it-works" aria-labelledby="how-it-works-title">
      <h2 id="how-it-works-title">How it works</h2>
      <ol>
        <li><strong>Pick a side.</strong> A narrative is a theme in crypto, such as AI Agents or Gaming. Each market puts two against each other, and each side is a basket of 10 coins from that CoinGecko category.</li>
        <li><strong>Place your bet.</strong> Bet test USDC before betting closes. You can add more until then, but you can't switch sides.</li>
        <li><strong>Watch the prices.</strong> The starting prices are recorded just after betting closes. Most markets run for 6 hours, then the final prices are recorded.</li>
        <li><strong>Collect if you win.</strong> The basket with the better return wins, even if both fall. Winners share the whole pool by bet size{config && `, minus a ${config.feeBps / 100}% fee`}.</li>
      </ol>
      <h3>When you get your money back</h3>
      <p>Everyone is refunded if one side has no bets, the result is a tie, or the prices can't be proven in time.</p>
      <h3>How you can check the result</h3>
      <p>Settlement prices come from CoinGecko with a signed proof from Reclaim. The Solana program checks each proof and works out the winner itself. To check a settled market yourself, open it and press Verify.</p>
    </section>
  );
}
