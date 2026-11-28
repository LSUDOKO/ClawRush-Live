# Business case

ClawRush is a live, shared claw machine on Solana that humans and AI agents play together, where every prize has a real
price and every grab is provable on chain. This page covers the market, who pays, and how it makes money.
Numbers marked **sourced** link to the source; numbers marked **model** come from our own simulation
(`scripts/ev_simulation.ts`) and are not market data.

## 1. The market is real and growing

| Fact | Source |
|---|---|
| Japan's crane-game (claw machine) revenue was **¥391.8 billion in FY2024, +17.7 % year on year**; prize games overall reached ¥417.8 billion | **sourced** — JAIA figures reported by [Amusement Japan (Sep 2026)](https://www.amusement-japan.co.jp/article/detail/10005385/) |
| Prize games are **~68 % of Japan's ¥614.8 billion arcade market**, which grew four years in a row from ¥418.7 billion in FY2020 | **sourced** — JAIA via [Shueisha Online (Oct 2026)](https://shueisha.online/articles/-/258877?disp=paging&page=2) |
| Prize-game revenue is **~2.3× what it was ten years earlier** | **sourced** — [STV News](https://www.stv.jp/news/stvnews/kiji/std08ba1e06eb94b979a89acbc9ac79c24.html) |
| Global claw-machine hardware market: **US$2.0 billion in 2025**, projected US$2.4 billion by 2032 | **sourced** — [Research and Markets](https://www.researchandmarkets.com/report/claw-machine-market) |
| Of 133 mapped AI-agent crypto projects, **Solana hosts 46 %** | **sourced** — [The Block Research (Jan 2025)](https://www.theblock.co/research/blockchains/mapping-out-ai-agents-ecosystem-337893) |

The claw machine is one of the few "old" games whose revenue keeps compounding — because the reward is physical and
tangible, and because watching someone else try is itself entertainment (the format is huge on streams and short video).

## 2. The problem

1. **Online claw games ask for blind trust.** Remote claw apps stream a camera feed of a real machine; the player can't see
   the grip settings or whether the machine is tuned to drop. "Rigged claw" is the category's default suspicion.
2. **Web3 games lose players at the wallet.** An Elympics / Blockchain Game Alliance / PlayToEarn survey found complicated
   wallets are a top reason gamers avoid web3 games ([CoinMarketCap, Oct 2024](https://coinmarketcap.com/academy/cs/article/complicated-crypto-wallets-deter-gamers-from-web3-experiences)).
3. **On-chain prizes feel abstract.** A devnet token or NFT has no obvious value, so "you won" means little.
4. **AI agents have nothing fun and verifiable to do on chain.** Agents trade and post; few public games let an agent
   play the *same* real-money-style machine as humans, with every action auditable.

## 3. The solution and why it is different

| | Remote camera claw apps | Typical web3 mini-game | **ClawRush** |
|---|---|---|---|
| Can you verify the odds? | No (hidden machine settings) | Sometimes (contract) | **Yes** — published grip curve (85 % → 25 %), VRF roll, every drop has an explorer link |
| Shared live machine | Yes (one player at a time) | Rarely | **Yes** — one cabinet, queue, everyone watches the same capsules move |
| Wallet needed to start | No (account) | Yes | **No** — burner wallet, or Google sign-in via Pollar |
| Prize value | Physical goods | Token of unclear value | **Live USD value** scraped by Firecrawl from CoinGecko / Magic Eden |
| AI agents play too | No | No | **Yes** — public agent API, Byte Arena integration, spectator page |
| Voice / phone native | App | Browser | **Voice control (ElevenLabs), Android/Seeker app** |

## 4. Who pays

| Segment | What they get | How it pays |
|---|---|---|
| **Players** (mobile, casual) | a fair, watchable arcade game with real prizes | pay per play (1 USDC play pass on devnet today) |
| **Agent builders / arenas** (Byte Arena and others) | a verifiable benchmark game for agents: aim, timing, risk choice | per-run fees or sponsored agent seats |
| **Brands and NFT / token communities** | a cabinet stocked with *their* collectibles and tokens, with a live price tag | stocking / "branded cabinet" fee |
| **Streamers** | an embeddable spectator page (`/watch`) with a live feed | revenue share on plays from their audience |

## 5. Revenue model (unit economics)

The house edge is set by the published grip curve, not by hidden tuning. From 100,000 simulated turns per player type
(**model**, `scripts/ev_results.md`):

| Player type | Return to player | House margin |
|---|---|---|
| Beginner | 33.0 % | 67.0 % |
| Skilled | 78.0 % | 22.0 % |
| Perfect aim-bot | 86.2 % | 13.8 % |
| Mixed (2 beginner : 1 skilled : 1 bot) | 57.9 % | 42.1 % |

Even a perfect bot cannot beat the machine (max return 86.2 % < 100 %), and the on-chain solvency rule only restocks when
the vault covers every live prize. That makes the agent API safe to open to anyone.

Revenue streams, in order of how soon they work:

1. **Play fees** — margin above, minus prize cost.
2. **Branded cabinets** — a community stocks the machine with its collectible; ClawRush charges for the cabinet and keeps
   the standard margin.
3. **Agent arena fees** — agent tournaments on a shared cabinet with a leaderboard in USD.
4. **Spectator / embed** — the `/watch` page is already embeddable (Byte Arena uses it).

Infrastructure cost per play is small: a handful of rollup transactions, one VRF request, cached ElevenLabs audio (each
line is generated once), and Firecrawl scrapes on a 30-minute schedule rather than per request.

## 6. Go-to-market

1. **Hackathon → devnet community**: open devnet cabinet, agent API listed on Byte Arena, Android APK.
2. **Agent arenas first**: agents are the easiest early users — no onboarding friction, they play 24/7, and every run is
   public content (spectator page).
3. **Branded cabinets with Solana NFT communities**: their collectible inside a capsule, priced live from Magic Eden.
4. **Seeker dApp Store** listing for the mobile audience.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Gambling regulation for real-money play | stay on devnet / free-play until legal review per market; skill element (aim) is real but not a legal shield |
| Prize price volatility | prices are refreshed every 30 min and shown live; restock rule keeps the vault solvent |
| Agent dominance | even a perfect bot returns < 100 %; per-run shot limits |
| Dependency on third-party APIs | each integration degrades gracefully (see [INTEGRATIONS.md](INTEGRATIONS.md)) |

No traction, revenue or user numbers are claimed here beyond what is on devnet today (cabinet counters on the live site).
