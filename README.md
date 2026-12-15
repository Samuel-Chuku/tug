**Judges: you can try Tug end to end in about 12 minutes, with no wallet and no setup.**\
**Try it:** [tug.hirving.dev](https://tug.hirving.dev) and press **Try a 5-minute tug, no wallet**. **Watch:** [the 3-minute demo](https://youtu.be/c4dH-v4kGBw).

1. **Start a 5-minute tug with no wallet.** Your browser gets a test wallet with devnet test money. Pick a match-up and back a side within 2 minutes. Up to 5 quick tugs start per day, because each one uses 2 price proofs from a monthly quota; if the day's are used, join one in progress or open any past market and run Verify there.
2. **Claim.** The race runs 5 minutes, then the final prices are proven and the market settles. If your side won, press **Claim**.
3. **Verify, then Try to tamper.** **Verify this result** reruns all 21 checks in your browser. **Try to tamper** changes one CoinGecko price by 1% in a copy of the proof, and the signature check fails.

> ### 📊 Evaluation: [EVALUATION.md](EVALUATION.md)
> **Pass criteria fixed in advance, results measured on devnet, 13 failure cases each with its test, the data behind every design choice, and all known limitations.** Reproduce the numbers with `npm run stats`.

# Tug

**Back a crypto narrative. The best basket over 6 hours wins the pot.**

Tug runs head-to-head markets between crypto narratives, such as *Real World Assets vs Memes*. Each side is a basket of 10 coins from a CoinGecko category. You back one side with USDC, and the basket with the higher 6-hour return wins the pool.

**Every settlement is checkable.** Opening and closing prices are CoinGecko API responses with a cryptographic proof attached. The Solana program verifies that proof before it accepts a price, and anyone can recheck a market with one command.

Built for the Long Tail hackathon (CoinGecko API × Superteam), Trading & Financial Markets track. Solana devnet only, with test USDC.

**Measured, not claimed:** 20 of 20 finished markets pass every verify check, every price proof landed inside its window, and a proof costs 96,000 to 146,000 compute units. Criteria, failure cases, results and limitations are in [EVALUATION.md](EVALUATION.md), and `npm run stats` reproduces the numbers from devnet.

**Live app:** [tug.hirving.dev](https://tug.hirving.dev) (devnet, test USDC; also at [tug-nine.vercel.app](https://tug-nine.vercel.app)). Quick tugs (5 minutes) are a demo mode for judges; real markets run 6 hours.

**Demo video (3 min):** [youtu.be/c4dH-v4kGBw](https://youtu.be/c4dH-v4kGBw)

![A settled market: the rope at the winner, the race chart, and Verify passing all 21 checks](assets/screenshots/market-verified-dark.webp)

| Today's market and the bet form | Every proof the program accepted |
|---|---|
| ![Home page: the live market, the race chart, line-ups and the bet form](assets/screenshots/home-light.webp) | ![Proofs page: every CoinGecko price proof, with links to the proof and its transaction](assets/screenshots/proofs-light.webp) |

![The how-it-works guide, with diagrams and screenshots](assets/screenshots/guide-dark.webp)

| | |
|---|---|
| Program (devnet) | [`EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S`](https://solscan.io/account/EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S?cluster=devnet) |
| Program source | commit [`d87f5df`](programs/tug/src), the last change to the program (adds 5-minute quick markets). The deployed bytes match a build of it (SHA-256 `649785c4…3dc2b81`). |
| IDL | [`idl/tug.json`](idl/tug.json), also published on-chain (SHA-256 `8f9a20b1…0220b`) |
| License | AGPL-3.0 |
| Started | 9 December 2026 |

## How a market works

1. **Opens.** The keeper picks two CoinGecko categories, builds a 10-coin basket from each, and creates the market on Solana. The coins and weights can't change after that.
2. **Takes bets.** You have up to 6 hours to back a side with at least 1 USDC.
3. **Locks.** Betting closes first, and only then are the starting prices taken. Nobody can bet after seeing them.
4. **Runs for 6 hours.**
5. **Settles.** The closing prices are proven, the program computes both returns, and anyone can trigger the payout.

Winners split the whole pool in proportion to their stakes, after a 2% fee. Everyone is refunded in full if one side has no bets, the two returns are within 0.01%, or a price proof doesn't arrive in time.

**Baskets.** Each takes the 10 largest eligible coins in a category, weighted by market cap with a 25% cap. Stablecoins, wrapped and bridged tokens, coins that barely move, coins trading under $1 million a day, and coins in both categories are left out.

## The app

| Page | What it shows |
|---|---|
| **Today** | The market that's racing, as a tug of war (the rope), a race chart of both baskets since lock, and line-up bubbles sized by coin weight. Next to it, the bet form for the market taking bets, which names the market it's for. |
| **Market page** (`/m/<id>`) | One market in full: result, race chart, **Verify** (21 checks run in your browser, each linked to its evidence), timeline and every bet. |
| **Proof viewer** (`/m/<id>/proof/start`, `/final`) | One price proof decoded: the exact CoinGecko request, who signed it, when, and all 20 prices. |
| **Past markets** | Every finished market, with an expandable summary of each. |
| **Proofs** | Every price proof the program has accepted, with a box to verify any market. |
| **How it works** | The full rules: how duels and coins are chosen, how prices are proven, how the winner and payouts are worked out, with diagrams. |
| **Your bets** | Each of your bets, with Claim or Refund when it's due. |

## How CoinGecko API is used

CoinGecko data decides what every market contains and who wins it.

| Endpoint | What it does in Tug |
|---|---|
| `/coins/markets?category=` | Finds each narrative's coins, market caps and volumes to build the baskets. Also fetches the coins that baskets exclude. |
| `/simple/price` | **Settles the market.** One request returns all 20 coins' prices, at full precision, with a proof. |
| `/coins/markets?ids=` | Names, logos and live prices in the app. For display only; it never affects a payout. |
| `/coins/{id}/market_chart/range` | The race chart: each coin's price every 5 minutes since lock, combined into each basket's return. For display only; the chart ends exactly on the proven result. |

The settlement request runs through [Reclaim zkFetch](https://github.com/reclaimprotocol/zk-fetch), which produces a signed proof that CoinGecko's API returned exactly that response. The API key travels as a private header, so it never appears in the proof. [A test checks that.](tests/proof_secrecy.test.mjs)

Prices are credited to CoinGecko everywhere they appear, including in the command line tool.

**Data use.** Each proof carries the 20 prices that settle its market, so they stay in Solana's transaction history; the program itself clears them once the market settles. The API key is only ever sent to Reclaim's attestor as a private header. We've raised both with the CoinGecko team and will adjust if they'd prefer otherwise.

## How Solana is used

The [Anchor program](programs/tug/src) holds the money and makes the decisions:

- **Custody.** Each market has its own USDC vault, owned by the program. The program can only pay bettors, the fee to the treasury, and a small reward to whoever submitted a proof.
- **Proof verification on-chain.** The program hashes the proof with Keccak, recovers the signer with the `secp256k1_recover` syscall, and checks that it's a known Reclaim attestor. It also checks that the request is the one fixed at creation, and that both the proof and its submission fall in a 15-minute window (4 minutes for 5-minute quick tugs). Then it reads all 20 prices. Measured on devnet: about 96,000 compute units for a starting proof, and about 145,000 for a final proof, which also computes both returns (`npm run stats`).
- **Settlement.** The program computes returns in fixed-point arithmetic, so anyone can reproduce them to the last digit.

```mermaid
flowchart LR
  CG[(CoinGecko API)]
  K[Keeper]
  R[Reclaim attestor]
  P[(Tug program<br/>Solana devnet)]
  U[Bettor]
  V[Verify tool<br/>anyone]
  CG -->|categories, market caps| K
  K -->|price request| R
  R -->|fetches 20 prices| CG
  R -->|signed proof| K
  K -->|creates markets, submits proofs| P
  U -->|bets, claims| P
  P -->|proofs and results| V
```

### On devnet

Market [#202612114](https://solscan.io/account/71oejXosTykhaUKDAS7NCeKidfnzoHxCWJEwhotqobCN?cluster=devnet), *Real World Assets vs Memes*, a 1-hour test market:

| Step | Transaction |
|---|---|
| Market created | [44P3PSfd…](https://solscan.io/tx/44P3PSfdcbdLmy6XPZm3vFBcNjg4Xh5CjLthx3ELMS7e1eArtXRiSPsNeghs8LkcAsWMbe59eWS5nSCF7VayYYWT?cluster=devnet) |
| Opening prices proven | [5JBnmuz5…](https://solscan.io/tx/5JBnmuz5Q5Y2sxd4whqXyZdL3fjjM4hdAwqcKKWLmoKa6g9dC5NvD2de3FbDiUPk4R5zbRhVHLjtcqTRDLt1m4vZ?cluster=devnet) |
| Closing prices proven | [3NwBrUnF…](https://solscan.io/tx/3NwBrUnFUfNm5aKSevmME7g4wVztUV7Sbcq1QhDtD1jt7E3wuiNePyu8cPfKJQ5VvfusHKUwvjKWCcTa7fTxysmJ?cluster=devnet) |
| Settled: Real World Assets won | [4rRLjb8W…](https://solscan.io/tx/4rRLjb8WpRG7dRguUw1mbLLG72h5g2ip7ypWDMzgrsZJSeW7x9gAi7SwLJXcenThqCBkJMmoiHjiw23icRmHse16?cluster=devnet) |
| Winnings claimed | [24F4hFzx…](https://solscan.io/tx/24F4hFzx1M3dDKPhqUxnD3Gk4xuRY79KHbL67uKQRNQzeg81FdCmhfjnmknQmjuLAtcQs5KCmcvBdJTRFUx7AQuT?cluster=devnet) |

Market [#202612113](https://solscan.io/account/6Ym8c8aMLnVg2MsefZhFiUhh64QNfoM1yEFrJ2T7hnbY?cluster=devnet), *AI Agents vs Gaming*, a full 6-hour market:

| Step | Transaction |
|---|---|
| Market created | [2xC4WJXz…](https://solscan.io/tx/2xC4WJXzJFcNGCipPDce4imTrXckuUkisxF2Ev7rdAvu8EgKN2pymRR8Bf4REkM6bDkA5xGZaepNxxfPNQK76BE7?cluster=devnet) |
| Opening prices proven | [3DeykYvK…](https://solscan.io/tx/3DeykYvKeEUjHa1Vj1piEyPP4mhbcLJFF5qaFHje3VZFZJBof6nhQmupWcUfoZ2LKhXCneGZyjWpq5kDDUrctZv4?cluster=devnet) |
| Closing prices proven | [cYcwXbEz…](https://solscan.io/tx/cYcwXbEzcibQrEyqukopeAfJT4SA8MRufjKjw49gzqxf7JHCpmBTWLU7SkCu1oKzdRydF2QhmssnNmK8Lofn7fq?cluster=devnet) |
| Settled: Gaming won, +0.29% vs −0.72% | [4RtTkgQf…](https://solscan.io/tx/4RtTkgQftMUqbmXs2wqSEYS2WuaVQUuGJ4q2TKgboqq9wYNGD5w38AnpBMnaw3nQbNhB89DheVLS21FuHXaHGAQQ?cluster=devnet) |
| Winnings claimed | [5bDCWrqc…](https://solscan.io/tx/5bDCWrqcQkH6PJe2JQ2z5W5YhfUnLWaQfTrnvq1VUrUQUR3HQBShwUwWYDsa77LkXLJPTS8BxdPTdAxuTEr3nGNg?cluster=devnet) |

`npm run verify -- 202612113` passes all 21 checks.

Market [#202612120](https://solscan.io/account/5CXBh6xANcLRQbLaRbau3Bgp6mhw78VfFQ6rX95pUWUX?cluster=devnet), *DePIN vs Solana Memes*, also 6 hours:

| Step | Transaction |
|---|---|
| Market created | [49SnW31R…](https://solscan.io/tx/49SnW31RjxYgocaSXEEVQm184MdVffwHXw4woEarzz2pbdodLzLbVnHHA58ocC4QJd5rfC5U5DjfgoPTK99y3go?cluster=devnet) |
| Opening prices proven | [2CLLVDJ9…](https://solscan.io/tx/2CLLVDJ92u3sE8wKYgpBqbBDrEMAyzqq7SRgK2vA1gYex7g2dw48qZZCRXTT7TuQ4fmRiFQy3kdqEnbAfijDobfu?cluster=devnet) |
| Closing prices proven | [4vkDbtdV…](https://solscan.io/tx/4vkDbtdV5Ch9FFjRV4jfMdL7oWzipq4Wc1y2PkbvX7AU2bLpTS5wBCXMHZcMshMdL4DAVqDGGyYvz1HCYr7gFKQg?cluster=devnet) |
| Settled: DePIN won, −0.15% vs −0.21% | [3RUeDYqe…](https://solscan.io/tx/3RUeDYqen5fmKRitgHYqPubKf7jyBDzBdhoNYmyK3q71RmEkLGC6xNQSbzKCHd8kiZQ8B6MCBpbjZRBQ2aFe9eD5?cluster=devnet) |
| Winnings claimed | [5wLRUiKx…](https://solscan.io/tx/5wLRUiKxGpySLXrWcWfH22XB44ZUgnabmqmkwgVnfmScRPc8HjUbMAwiHD2jo3qiReogEy93CjTLy8Kbm3prNW8d?cluster=devnet) |

`npm run verify -- 202612120` passes all 21 checks.

Market [#202612122](https://solscan.io/account/AuMP1hHrU46RZihf88JxAeEn2K58CW6t67oSxZhmLmwG?cluster=devnet), *Artificial Intelligence vs Memes*, also 6 hours:

| Step | Transaction |
|---|---|
| Market created | [2tFNeH7x…](https://solscan.io/tx/2tFNeH7xDdYwWB1TBvshDeVZuxEV5AWL3fwtS4C4o1ecW8PTp27PK484zCMoRxNoXc6zEeZ9oJkz8MCm5jTCNKN2?cluster=devnet) |
| Opening prices proven | [5Ke8f3Qn…](https://solscan.io/tx/5Ke8f3Qn1VhDugx4NamxqdHZ2LJ7xWjctrAXrJKeBtUYzkfwPageNEtDDi84Ve5z6eXt5m4hAfEyGP82bBwaq63A?cluster=devnet) |
| Closing prices proven | [5a1VVLoz…](https://solscan.io/tx/5a1VVLozUg45aZLzkLGQLbBFpGWPpBX9YgVDx8x6cD6LFn4pAaEhfdLcwoBWdzshTxHy5NTk8r1KFX18srujbAhA?cluster=devnet) |
| Settled: Memes won, +0.81% vs −0.44% | [49FDF4kS…](https://solscan.io/tx/49FDF4kSDqdB8HCJNoeRhXM6qHeA9DEUmj7XLZ4g14YCLbf9EAHsN9tYDsoxKj7k1eDa1qU9zxtQAMHsg8sXBg3c?cluster=devnet) |
| Winnings claimed (team starter bet) | [2BGWWuU7…](https://solscan.io/tx/2BGWWuU7D9pvCFZTrc4uhQD7ktd5dtVNhzQaND2EYoFoVW5eWV7ApCsYCjTD66ig2GmLnAdefBJVv5FbGBDevA1?cluster=devnet) |

`npm run verify -- 202612122` passes all 21 checks. The app's **Proofs** page lists every proof since, for every market.

## Check a market yourself

Open any market in the app and press **Verify this result**, or enter a market id on the **Proofs** page. Your browser reads the proofs from Solana directly. Or use the command line, which needs no keys:

```sh
git clone https://github.com/Samuel-Chuku/tug.git
cd tug/keeper && npm install --ignore-scripts && cd ..
npm run verify -- 202612114
```

`--ignore-scripts` skips downloading zkFetch's proving files, which only the keeper needs. The install then takes seconds.

The tool ignores what the keeper and the program claim. It rebuilds the price proofs from Solana's transaction history, recovers who signed them, recomputes both returns, and prints PASS or FAIL for each check.

To see a failure, add `--tamper`: it raises one CoinGecko price by 1% in a copy of the starting proof, and the signature checks fail. `npm run stats` runs the checks on every market and reports timing and compute cost.

## Run it

You need Node 22.19 or newer. The keeper also needs Linux x64 with glibc.

**The app**

```sh
cp .env.example .env.local    # set COINGECKO_API_KEY
cd app && npm install
npm run dev                   # http://localhost:3000
```

To bet, set your wallet to devnet and get test [USDC](https://faucet.circle.com) and [SOL](https://faucet.solana.com).

**The tests**

The program tests need the [Solana CLI](https://solana.com/docs/intro/installation) 4.4 or newer, with platform-tools v1.57. From the repo root:

```sh
npm install
cargo-build-sbf --manifest-path programs/tug/Cargo.toml
npm test                                    # program
cd keeper && npm install --ignore-scripts && npm test   # keeper and verify tool
cd ../app && npm install && npm test        # app
```

They cover every rule in the program, including a run of 200 random markets that accounts for every unit of USDC. A few checks use a real price proof, which they read from devnet as they run; without internet they're skipped, not failed.

**Your own deployment**

1. Generate a program keypair at `target/deploy/tug-keypair.json`. Put its address in `declare_id!` in `programs/tug/src/lib.rs`, and in `PROGRAM` in both `keeper/src/lib/tug.ts` and `app/lib/tug.ts`.
2. Build the program as above, then deploy it to devnet with `solana program deploy`.
3. Install the keeper in full with `cd keeper && npm install` (no `--ignore-scripts`): zkFetch downloads its proving files, which can take several minutes. Fill in the rest of `.env.local`. You need a [Reclaim Builder](https://build.reclaimprotocol.org) organization token and a funded keeper keypair.
4. From `keeper/`, run `npm run init-config -- <path to your deployer keypair>` once, then `npm start`.
5. The config starts with 1-hour test markets allowed. Turn them off with `npm run set-short -- <path to your deployer keypair> off`. It changes nothing else.

## What you're trusting

- **Reclaim's attestor** to sign only what CoinGecko really returned. The program stores the list of accepted attestors, and the admin can update it.
- **Tug's keeper** for the moment each price was taken. Some Reclaim proofs let the submitter choose the timestamp, and the program can't tell those apart, so only the keeper can submit. A dishonest keeper couldn't invent a price, but could pick a favorable one from about 10 minutes before the deadline to 15 minutes after. If the keeper goes offline, the market refunds.
- **Tug's deployer**, who can upgrade the program while it's on devnet.

## Known limits

The full list, with the trust model, is in [EVALUATION.md §5](EVALUATION.md#5-limitations).

- The code has not been audited. It's a devnet prototype and isn't available for real money.
- Quick tugs last 5 minutes, so some end within 0.01% and refund. Up to 5 start per day, to protect the proof quota.
- The free Reclaim plan limits how many prices can be proven each month, so markets stop at a fixed budget and refund instead of settling without a proof.
- The program clears the prices it stores, but Solana's transaction history keeps the proofs. That's what makes markets checkable later.
- Winnings not claimed within 30 days of a market ending go to the treasury.
- The Tug team places small bets on both sides to get markets started, from wallets separate from the keeper's. The app says so.

## What's next for Tug

**1. To mainnet, safely.** Tug moves real money only once these are done, in this order:
- **An independent audit** of the program, then mainnet USDC with low stake limits that rise as markets run cleanly.
- **More than one attestor.** Accept a price only when two independent Reclaim attestors sign the same CoinGecko response, so no single signer can decide a market.
- **Anyone can submit proofs.** Today only Tug's keeper may, because some proofs let the submitter set the timestamp. Once proofs carry a timestamp the submitter can't choose, the keeper becomes optional and the snapshot reward pays whoever posts first.
- **A paid proof plan** with Reclaim, so the monthly quota never limits how many markets run.
- **A second keeper** in another region, so one server going down never forces a refund.
- **Upgrade authority** moved to a multisig, then frozen once the program is final.

**2. More ways to trade a narrative.**
- **Narrative Race: four themes, one pot.** Four CoinGecko categories, five coins each, best basket takes the pool. That's still 20 prices, so one proof per snapshot at the same cost.
- **Sell a bet before the market ends.** Each bet becomes a token you can sell at any price you agree on while the market runs; whoever holds it at the end collects.
- **Tugs anyone can start.** Pick two categories and a length (1 hour to 1 week), and the market opens with the same rules and proofs.
- **Leaderboards and streaks** for the best narrative calls, settled by the same proven prices.

**3. Better baskets and data.**
- Every CoinGecko category as a possible side, with liquidity checks before a market opens.
- Methodology notes for each basket (why each coin is in it, and at what weight), published next to the market.
- Historical race charts from CoinGecko for every past market, so anyone can backtest a narrative.

**4. Easier to check.**
- The verify tool as a package anyone can run with one command, and a public page of every market's 21 checks, refreshed daily.
- A forged-proof refusal on every market, already live from 15 Dec, kept for every new market.

## Repository

| Folder | What's in it |
|---|---|
| [`programs/tug`](programs/tug) | The Solana program (Anchor, Rust) |
| [`keeper`](keeper) | Creates, proves and settles markets |
| [`cli`](cli) | The verify tool |
| [`app`](app) | The web app (Next.js) |
| [`tests`](tests) | Program tests |
| [**`EVALUATION.md`**](EVALUATION.md) | **Criteria, measured results, failure cases and limitations** |

## License

[AGPL-3.0](LICENSE). Data by [CoinGecko API](https://www.coingecko.com/en/api).
