'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { arrange } from '../lib/market.ts';
import { PROGRAM } from '../lib/tug.ts';
import { useNow } from './hooks.ts';
import { useTug } from './home.tsx';
import type { IconName } from './icons.tsx';
import { Ext } from './icons.tsx';
import { Card } from './ui.tsx';
import { Figure, PayoutDiagram, ProofFlowDiagram, ReturnDiagram, Shot, TimelineDiagram } from './figures.tsx';

const SECTIONS: [id: string, title: string, icon: IconName][] = [
  ['short', 'The short version', 'flag'],
  ['duels', 'How the two sides are chosen', 'rope'],
  ['baskets', 'How the 10 coins are picked', 'bubbles'],
  ['betting', 'Placing a bet', 'bet'],
  ['prices', 'How prices are proven', 'seal'],
  ['winner', 'How the winner is decided', 'chart'],
  ['payout', 'How winnings are paid', 'pool'],
  ['refunds', 'When everyone is refunded', 'clock'],
  ['starter', 'Team starter bets', 'list'],
  ['check', 'Check a result yourself', 'seal'],
  ['trust', 'What you still trust', 'flag'],
];

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a className="tg-link" href={href} target="_blank" rel="noopener">{children}<Ext /></a>;
const cat = (id: string, name: string) => <Out href={`https://www.coingecko.com/en/categories/${id}`}>{name}</Out>;

/** The full guide at /how-it-works. Numbers come from the program's config where it has them. */
export function GuidePage() {
  const tug = useTug(), now = useNow(), c = tug.data?.config;
  const { open, live, past } = tug.data && now ? arrange(tug.data.markets, now) : { open: undefined, live: undefined, past: [] };
  const settled = past.find(m => m.state === 1 || (m.state === 3 && m.winner !== 255)), current = live ?? open;
  const fee = c ? c.feeBps / 100 : 2, min = c ? Number(c.minStake) / 1e6 : 1, max = c ? Number(c.maxStake) / 1e6 : 1000, window = c ? c.toleranceS / 60 : 15;
  /** A guide section: text, with a figure beside it (side) or under it (wide). */
  const sec = (id: string, children: ReactNode, fig?: ReactNode, wide?: boolean) => {
    const [, title, icon] = SECTIONS.find(s => s[0] === id)!;
    return <Card icon={icon} title={title} id={id}><div className={fig ? (wide ? 'tg-split tg-split-wide' : 'tg-split') : undefined}><div className="tg-prose">{children}</div>{fig}</div></Card>;
  };
  const marketLink = current ? <Link className="tg-link" href={`/m/${current.id}`}>today&apos;s market (#{current.id})</Link> : <Link className="tg-link" href="/">today&apos;s market</Link>;
  const verifyLink = settled ? <Link className="tg-link" href={`/m/${settled.id}#verify`}>Verify on market #{settled.id}</Link> : <Link className="tg-link" href="/markets">any past market</Link>;

  return (
    <>
      <header className="tg-guide-head">
        <span className="tg-caps tg-muted">Guide</span>
        <h1>How Tug works</h1>
        <p>Tug is a tug of war between two crypto narratives. Each market lasts 6 hours, its prices come from CoinGecko, and the result is settled on Solana from proofs anyone can check. This guide covers every rule, with links to the real pages and transactions.</p>
      </header>
      <div className="tg-guide">
        <nav className="tg-toc" aria-label="On this page">
          <span className="tg-caps tg-muted">On this page</span>
          <ol>{SECTIONS.map(([id, title], i) => <li key={id}><a href={`#${id}`}><span className="tg-mono">{String(i + 1).padStart(2, '0')}</span>{title}</a></li>)}</ol>
        </nav>
        <div className="tg-col">
          {sec('short', <>
            <ol className="tg-steps">
              <li><b>Pick a side.</b> Two baskets of 10 coins, each drawn from a CoinGecko category such as AI Agents or Gaming. Back the basket you think will do better over the next 6 hours.</li>
              <li><b>Betting closes, prices get proven.</b> At lock, Tug fetches every coin&apos;s price from CoinGecko through Reclaim, and the Solana program checks the proof before storing the prices.</li>
              <li><b>The better basket wins.</b> Six hours later the final prices are proven the same way. The basket with the higher return wins, even if both fell.</li>
              <li><b>Winners share the pool.</b> The winning side splits everything that was bet, minus a {fee}% fee, in proportion to each bet.</li>
            </ol>
            <p>Everything runs on Solana devnet with test USDC. No real money is involved. Start at {marketLink}, or see <Link className="tg-link" href="/markets">every past market</Link>.</p>
          </>, <Figure caption={<>A finished market: the rope ends at the winner, and the result links to the transaction that proved it. <Link className="tg-link" href="/markets">See all past markets</Link>.</>} wide><Shot name="rope" w={1800} h={702} alt="A settled market card: Real World Assets returned −0.51%, Gaming +0.02%. Gaming wins by 0.53%, proven on Solana." /></Figure>, true)}

          {sec('duels', <>
            <p>Each market is a duel between two CoinGecko categories. The pairings come from a fixed rotation, so nobody picks a matchup after seeing prices:</p>
            <ul className="tg-duels">
              <li>{cat('ai-agents', 'AI Agents')} vs {cat('solana-meme-coins', 'Solana Memes')}</li>
              <li>{cat('depin', 'DePIN')} vs {cat('gaming', 'Gaming')}</li>
              <li>{cat('real-world-assets-rwa', 'Real World Assets')} vs {cat('meme-token', 'Memes')}</li>
              <li>AI Agents vs Gaming</li>
              <li>DePIN vs Solana Memes</li>
              <li>Real World Assets vs Gaming</li>
              <li>{cat('artificial-intelligence', 'Artificial Intelligence')} vs Memes</li>
              <li>Real World Assets vs Solana Memes</li>
            </ul>
            <p>The slot&apos;s position in the day decides which duel comes next. If either category can&apos;t fill a basket of 10 coins that day, that duel is skipped and the next one in the rotation is used.</p>
            <p><b>Timing.</b> Markets lock at 00:00, 06:00, 12:00 or 18:00 UTC. Each one opens for betting 6 hours before its lock, so while one market is being measured, the next is already taking bets. After lock the market runs for 6 hours, then settles.</p>
          </>, <Figure caption="Example times for a market that locks at 12:00 UTC."><TimelineDiagram /></Figure>)}

          {sec('baskets', <>
            <p>When a market is created, Tug reads each category from CoinGecko, sorted by market cap, and drops any coin that:</p>
            <ul>
              <li>tracks another asset: stablecoins, wrapped, bridged and staked tokens, tokenized stocks and gold;</li>
              <li>traded under $1,000,000 in the last 24 hours;</li>
              <li>barely moved in the last 7 days (less than 2% between its high and low);</li>
              <li>appears in both categories, so no coin plays for both sides.</li>
            </ul>
            <p>The 10 largest coins left form the basket. Each coin is weighted by its market cap, with no coin above 25%, so one giant can&apos;t decide the result alone. The coins and weights are written on-chain when the market is created and can&apos;t change afterwards.</p>
            <p>You can see both baskets in the line-ups on {marketLink}: bubble size is the coin&apos;s weight, and the colour shows how it has moved since lock.</p>
          </>, <Figure caption="The line-ups: each bubble is a coin, sized by its weight in the basket." wide><Shot name="lineup" w={1800} h={888} alt="Line-ups: two clusters of coin bubbles, one per basket, sized by weight." /></Figure>, true)}

          {sec('betting', <>
            <ul>
              <li><b>Connect a Solana wallet</b> that supports devnet, such as Phantom or Solflare. You need devnet USDC to bet and a little devnet SOL for fees.</li>
              <li><b>Choose a side and an amount</b> from {min} to {max.toLocaleString('en-US')} USDC in total per market. Before you sign, the form shows what your bet would pay if your side wins at the current pool sizes.</li>
              <li><b>One side per market.</b> You can add to your bet as often as you like until lock, but only on the side you picked first. Each top-up is listed separately in <Link className="tg-link" href="/bets">your bets</Link>.</li>
              <li><b>Betting closes at lock.</b> After that, nobody can enter, so no one can bet once the starting prices are known.</li>
            </ul>
            <p>Your USDC goes into a vault controlled by the program, not by the Tug team. Only the program&apos;s rules can pay it out.</p>
          </>, <Figure caption="The bet form shows your payout before you sign."><div className="tg-shot-narrow"><Shot name="bet" w={880} h={1199} alt="The bet form: a countdown to lock, two side buttons, an amount of 10 USDC and the payout if that side wins." /></div></Figure>)}

          {sec('prices', <>
            <p>Two price snapshots decide every market: the <b>starting prices</b> at lock and the <b>final prices</b> 6 hours later. Each snapshot is one request to CoinGecko&apos;s API for all 20 coins.</p>
            <ol className="tg-steps">
              <li>Two minutes after the boundary, the keeper (Tug&apos;s automated server) makes the request through <Out href="https://reclaimprotocol.org">Reclaim zkFetch</Out>. A Reclaim attestor sees the real response from CoinGecko and signs a proof of it. The API key travels in a private header and never appears in the proof.</li>
              <li>The keeper sends the proof to the Solana program, which checks that a known attestor signed it, that the request was exactly this market&apos;s 20 coins, and that it was made within {window} minutes after the boundary.</li>
              <li>Only then does the program read each coin&apos;s price out of the signed response and store it. If two valid proofs arrive, the earlier one wins, so nobody can wait for a better moment.</li>
            </ol>
            <p>Each proof can be opened in full. {settled ? <>For example, the <Link className="tg-link" href={`/m/${settled.id}/proof/start`}>starting proof</Link> and <Link className="tg-link" href={`/m/${settled.id}/proof/final`}>final proof</Link> of market #{settled.id}.</> : 'Every settled market links to its proofs.'}</p>
          </>, <Figure caption="One request, one signature, four checks on-chain." wide><ProofFlowDiagram /></Figure>, true)}

          {sec('winner', <>
            <p>Each basket&apos;s return is the weighted average of its coins&apos; price changes from the starting prices to the final prices:</p>
            <div className="tg-well tg-eq tg-mono">return = Σ weight × (final price ÷ starting price) − 1</div>
            <p><b>Example</b> (made-up numbers): a basket with three coins weighted 50%, 30% and 20% that moved +3%, +1% and −2% returns 0.5 × 3 + 0.3 × 1 + 0.2 × (−2) = <b>+1.40%</b>.</p>
            <p>The side with the higher return wins. It&apos;s relative: if both baskets fall, the one that fell less wins. The program computes both returns itself, on-chain, from the proven prices. Nobody enters a result by hand.</p>
            <p>On the home page the rope shows this live. It leans toward the side that&apos;s ahead, and those live numbers are marked as estimates from current prices until the final proof lands.</p>
          </>, <Figure caption="Example with made-up numbers. Real baskets have 10 coins."><ReturnDiagram /></Figure>)}

          {sec('payout', <>
            <p>All bets on both sides form one pool. When the market settles:</p>
            <ul>
              <li>a {fee}% fee is taken from the whole pool. It pays the keeper 0.25 USDC for each of the two snapshots it proved, and the rest goes to the treasury;</li>
              <li>the rest is shared among the winning side&apos;s bets, in proportion to their size.</li>
            </ul>
            <div className="tg-well tg-eq tg-mono">your payout = your bet × (pool − fee) ÷ winning side&apos;s total</div>
            <p><b>Example:</b> 60 USDC is on A and 40 USDC on B, so the pool is 100 and the fee is {fee}. B wins, so B&apos;s 40 USDC of bets share {100 - fee} USDC. A 10 USDC bet on B gets 10 × {100 - fee} ÷ 40 = <b>{(10 * (100 - fee) / 40).toFixed(2)} USDC</b>. The side with less money on it pays more per USDC if it wins.</p>
            <p><b>Collecting.</b> Winnings aren&apos;t sent automatically. Once the market settles, a <b>Claim</b> button appears in <Link className="tg-link" href="/bets">your bets</Link> and on the market&apos;s page. One transaction pays you. Claim within 30 days: after that, anything left in the market can be swept to the treasury.</p>
          </>, <Figure caption="The same example, drawn."><PayoutDiagram fee={fee} /></Figure>)}

          {sec('refunds', <>
            <p>The program voids a market, and every bet can be refunded in full with no fee, when:</p>
            <ul>
              <li><b>One side has no bets at lock.</b> There&apos;s no one to win from.</li>
              <li><b>It&apos;s a tie.</b> The two returns are within 0.01% of each other.</li>
              <li><b>A proof is missing or late.</b> If a valid starting or final proof doesn&apos;t arrive in its {window}-minute window, anyone can void the market 2 hours later.</li>
            </ul>
            <p>A <b>Refund</b> button then appears, also for 30 days, in <Link className="tg-link" href="/bets">your bets</Link>. Voided markets are hatched in grey, never in a team colour.</p>
          </>)}

          {sec('starter', <>
            <p>A market with an empty side can only refund, so the team bets a small amount on both sides of every market from two public wallets, alternating sides. These bets are equal in size, labelled <span className="tg-row" style={{ display: 'inline-flex' }}><span className="tg-hatch-sq" aria-hidden="true" />team starter bet</span> in each market&apos;s bets list, and hatched in the pool bar.</p>
            <ul>
              <li><Out href="https://solscan.io/account/64VDr3jAbsLeZQjQ4DrcjAkuK1gtf7CvcNkh9cy6ziro?cluster=devnet">Seed wallet 1</Out> and <Out href="https://solscan.io/account/CoBNH9mRksn2zom8DRF29UDcHXdHmvemgXVK3Uzw1bpY?cluster=devnet">seed wallet 2</Out> on Solscan.</li>
              <li>The keeper, which chooses when prices are fetched, never bets.</li>
            </ul>
          </>)}

          {sec('check', <>
            <p>You don&apos;t need to trust this website to know a result is right.</p>
            <ol className="tg-steps">
              <li><b>In your browser.</b> Every market page has a Verify panel. It reads the proofs straight from Solana&apos;s transaction history, recovers who signed them, recomputes both returns and shows each check with a link to its evidence. Try {verifyLink}.</li>
              <li><b>From the command line.</b> The verify tool runs the same 21 checks and needs no keys: <code className="tg-mono">npm run verify -- &lt;market id&gt;</code></li>
              <li><b>On Solscan.</b> Every bet, proof, settlement and claim is a public transaction. The program is <Out href={`https://solscan.io/account/${PROGRAM.toBase58()}?cluster=devnet`}>{PROGRAM.toBase58().slice(0, 8)}…</Out></li>
            </ol>
          </>, <Figure caption={<>The Verify panel after a run: 21 of 21 checks, each with a link to its evidence. {settled && <Link className="tg-link" href={`/m/${settled.id}#verify`}>Run it yourself</Link>}</>} wide><Shot name="verify" w={1800} h={849} alt="Verify this result: Result verified, 21 of 21 checks passed, in three groups: starting prices, final prices and result." /></Figure>, true)}

          {sec('trust', <>
            <p>Proofs remove most of the trust, but not all of it. You still trust that:</p>
            <ul>
              <li><b>CoinGecko</b> reports fair prices. Tug proves what CoinGecko said, not what the market &quot;really&quot; was.</li>
              <li><b>Reclaim&apos;s attestor</b> signs only what it actually saw. The program accepts only the attestor addresses listed in its config.</li>
              <li><b>The keeper</b> fetches on time. It can&apos;t choose prices or pick a late moment, because the earliest valid proof in a {window}-minute window wins, but if it goes offline the market voids and everyone is refunded.</li>
            </ul>
            <p>Ready? Go to {marketLink}.</p>
          </>)}
        </div>
      </div>
    </>
  );
}
