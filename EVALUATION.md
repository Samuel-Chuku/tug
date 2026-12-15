# Evaluating Tug

This page states what Tug claims, the criterion each claim must meet, how anyone can check it, and the result measured on Solana devnet. Every number here comes from a command in this repo, so it can be reproduced without our keys.

Measured on **15 Dec 2026, 13:49 UTC**, with `npm run stats` (program `EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S`, commit `d87f5df`). **The raw record is committed: [evaluation/stats-2026-12-15.json](evaluation/stats-2026-12-15.json)**, so you can compare it with a fresh run.

## 1. Criteria and results

| # | Claim | Pass criterion, fixed in advance | How to check | Result |
|---|---|---|---|---|
| E1 | Every settled result can be checked by anyone | 100% of finished markets with price proofs pass every verify check | `npm run stats`, or `npm run verify -- <id>` per market, or **Verify** in the app | **20 of 20** pass (19 settled, 1 refunded tie) |
| E2 | Prices come from CoinGecko, unaltered | Each proof is signed by a Reclaim attestor the program trusts, for the exact request fixed when the market was created | Checks "signed by an attestor the program trusts" and "request fixed when the market was made" | 40 of 40 proofs pass both |
| E3 | Prices are taken at the deadline, not chosen later | Proof timestamp and its arrival on Solana both inside the window: 900 s (240 s for 5-minute markets) | Stats columns `open+s`, `close+s` | Timestamps 44 to 113 s after the deadline (median 79). Posted 128 to 179 s after. 0 of 40 outside the window |
| E4 | Verifying on Solana is affordable | Each proof submission under 400,000 compute units | Stats column `CU` | 95,168 to 97,158 CU for a starting proof; 144,484 to 145,373 for a final proof (it also computes both returns) |
| E5 | The API key never leaves the server | The CoinGecko key appears in no proof's parameters or context | `tests/proof_secrecy.test.mjs` (also proves the check would catch a planted key) | Pass |
| E6 | No money can be created or lost | Across random markets, vault in = winners out + fee + refunds + dust swept, to the unit | Test "funds are conserved across 200 random markets" | Pass, 200 of 200 |
| E7 | A forged price is refused | Changing any signed byte makes the proof fail | Tests "the real proof fails once any signed byte changes", "a forged, altered or unlisted proof is caught"; `npm run verify -- <id> --tamper`; **Try to tamper** in the app | Pass: a 1% edit to one price recovers a different signer (`0x7176…22dd`), and the check fails with exit code 1. **On-chain:** a forged proof sent to the program was refused with `UnknownAttestor`: [failed transaction](https://solscan.io/tx/fegEZnyfrALnsbiuL161K49v2DBupC2BWpXLGzyCFtSHRxXjGHj3AwofaKHr1emZ9hCM5iDruyMT4AnSbbiauN2?cluster=devnet) |
| E8 | Bettors are never stuck | Every market ends settled or refunded; refunds cover a missing proof, an empty side and a tie | Tests in §2; stats `result` column | 20 of 20 finished markets ended; the one tie refunded in full |
| E9 | Two independent verifiers agree | The command-line tool and the browser give the same report for the same market | Test "both verifiers give the same report" | Pass |
| E10 | The suite is reproducible | All tests pass from a clean clone; tests that need a real proof read it from devnet and are skipped (not failed) offline | §4 | 55 program, 40 keeper, 27 app: all pass |

## 2. Failure cases: what goes wrong, what happens, where it's shown

Every rule has a test named after it that fails when the rule is broken.

| Failure | What the program does | Test | See it live |
|---|---|---|---|
| A price is edited after signing | Rejects the proof: the recovered signer is not a trusted attestor | `the real proof fails once any signed byte changes` | **Try to tamper** on any market page; `npm run verify -- 202612122 --tamper`; the program refusing it on devnet: [failed transaction](https://solscan.io/tx/fegEZnyfrALnsbiuL161K49v2DBupC2BWpXLGzyCFtSHRxXjGHj3AwofaKHr1emZ9hCM5iDruyMT4AnSbbiauN2?cluster=devnet), reproducible with `npm run tamper-demo` (keeper key needed). From 15 Dec the keeper does this for every market right after its starting proof lands, and each market page links its own refused transaction |
| Proof from an unknown or removed attestor | Rejects | `an unknown attestor key is rejected`, `a removed attestor can no longer sign snapshots` | |
| Proof for other coins, another request or another currency | Rejects | `a claim for a different request is rejected`, `a proof for other coins or another currency is caught` | |
| Proof taken before or long after the deadline | Rejects | `the proof timestamp must be inside the window`, `a backdated proof submitted hours later is rejected` | |
| Prices planted in the human-readable label | Never read | `prices planted in contextMessage are never read` | |
| A coin missing, repeated or badly priced | Rejects | `a body with a missing, repeated, extra or badly priced coin is rejected` | |
| Bet after betting closes | Refused | `entries close exactly at lock` | The bet form disables at lock |
| One side has no bets | Refund in full | `a market with one empty side voids and refunds in full` | Shows "Only one side had bets…" |
| Returns within 0.01% | Tie, refund in full | `a gap under 1 basis point is a tie; exactly 1 is not` | Quick tug #179732876001 (gap 0.02 bp): "Prices barely moved, so everyone got their money back" |
| A proof never arrives (keeper down, quota used up) | Anyone can void after the grace period; refund in full | `a missing snapshot voids only after the grace period`, `a quick market with a missing snapshot voids after 900 s` | |
| Someone claims twice or for another wallet | Refused | `nobody is paid twice, and nobody can claim for someone else` | |
| Admin pauses the program | New markets and bets stop; payouts never do | `a pause blocks new markets and entries, but never payouts` | |
| The CoinGecko key leaks into a proof | The test fails the build | `the CoinGecko key never appears in a proof` | |

## 3. Design choices, and the data behind them

| Choice | Data | Source |
|---|---|---|
| 15-minute proof window, proof started 2 minutes after the deadline | Proof timestamps land 44 to 113 s after the deadline; Reclaim's clock was seen up to ~65 s behind | Stats `open+s`; keeper logs, 15 Dec |
| 4-minute window and 80 s start for 5-minute markets | The window must end before the race does (300 s). Starting at 50 s gave proofs stamped 15 to 18 s *before* the window, so the start moved to 80 s | Keeper log for #179733083300 |
| Ties under 1 basis point refund | Winning gaps measured: 1.91 to 211 bp (median 38). In 5 minutes, 1 of 3 quick tugs tied (0.02 bp), while 20 of 20 coins still moved every minute (−0.24% to +0.28% over 4 minutes) | Stats `gap bp`; CoinGecko sampling, 15 Dec |
| At most 5 quick tugs a day | Reclaim's free plan proves 100 responses a month. Each market needs 2. 44 were used by 15 Dec | `keeper/state/zkfetch-budget.json` on the keeper |
| One proof covers all 20 coins | One `/simple/price` request for 20 ids keeps each snapshot to one proof and under 146,000 CU | Stats `CU` |
| 25% weight cap, $1M daily volume, drop coins under 2% weekly range | Stops one coin deciding a basket, and drops stablecoins and wrapped tokens that track something else | `keeper/src/lib/basket.ts` and its tests |

## 4. Reproduce

```sh
git clone https://github.com/Samuel-Chuku/tug.git && cd tug
npm install && cargo-build-sbf --manifest-path programs/tug/Cargo.toml
npm test                                                   # 55 program tests
(cd keeper && npm install --ignore-scripts && npm test)    # 40 keeper and verify-tool tests
(cd app && npm install && npm test)                        # 27 app tests
npm run stats                                              # §1 numbers, from devnet
npm run verify -- 202612113                                # one market: all 21 checks pass
npm run verify -- 202612113 --tamper                       # the same market with one price edited: FAIL
```

`npm run stats` and `npm run verify` need no keys. On the public devnet endpoint `stats` paces itself; if devnet refuses a read, that market says so and you can run it again. Set `SOLANA_RPC_URL` to your own endpoint for a faster run.

## 5. Limitations

**Trust**
- Reclaim's attestor must sign only what CoinGecko returned. The program checks *which* attestor signed, not what CoinGecko served.
- Only Tug's keeper may submit proofs, because some Reclaim proofs let the submitter set the timestamp. A dishonest keeper still can't invent a price, but could pick among real prices inside the window.
- The deployer can upgrade the program on devnet.

**Scope**
- Devnet only, unaudited, test USDC. Not available for real money.
- The keeper is one process on one server. If it stops, markets refund after the grace period instead of settling.
- Proofs are limited by Reclaim's monthly quota. When it runs out, markets refund. Quick tugs are capped at 5 a day to protect it.
- The race chart and live estimates use CoinGecko's display prices and are labelled as estimates. Only the two proven snapshots decide a market.

**Quick tugs (judge mode)**
- 5 minutes is short: some races end within 1 basis point and refund. Real markets run 6 hours.
- The test wallet's key lives in the browser's local storage. Clearing site data loses it, along with any test money in it.
- The faucet and the quick-tug button sign on the server with a faucet wallet and the keeper key (Vercel env). The keeper key can create markets and submit proofs, but cannot move bettors' funds or forge prices. The faucet's per-network limit is best effort.
- The browser reads Solana through the public devnet endpoint, which rate-limits bursts. Verify retries once.

**Market**
- The team places starter bets from separate wallets, labelled "team starter bet" everywhere, so most pools are mostly team money on devnet.
- Winnings unclaimed for 30 days go to the treasury.
- Proofs stay in Solana's transaction history, which is what makes markets checkable later.

Data by [CoinGecko API](https://www.coingecko.com/en/api).
