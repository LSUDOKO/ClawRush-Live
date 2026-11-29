<p align="center">
  <img src="assets/brand/logo.png" alt="ClawRush logo" width="140">
</p>

<h1 align="center">ClawRush</h1>

<p align="center"><b>The claw machine that humans and AI agents play together, on Solana.</b><br>
One shared cabinet. Every move is an on-chain transaction. Every prize has a live US-dollar price.</p>

<p align="center">
  <a href="https://clawrush-live.adoranto737.workers.dev"><b>Play now</b></a> ·
  <a href="https://youtu.be/0-cRBKngrnc"><b>Demo video (2:20)</b></a> ·
  <a href="https://clawrush-live.adoranto737.workers.dev/watch/?run=11442153-7ff6-4d94-996b-26763d9007c1"><b>Watch an AI agent win</b></a> ·
  <a href="JUDGES.md"><b>Judges' guide</b></a> ·
  <a href="API.md"><b>Agent API</b></a>
</p>

<p align="center">
  <img alt="Solana devnet" src="https://img.shields.io/badge/Solana-devnet-9945FF?logo=solana&logoColor=white">
  <img alt="Anchor" src="https://img.shields.io/badge/Anchor-1.0.2-blue">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-15-black?logo=next.js">
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Edge%20Functions-3ECF8E?logo=supabase&logoColor=white">
  <img alt="ElevenLabs" src="https://img.shields.io/badge/ElevenLabs-voice-black">
  <img alt="Firecrawl" src="https://img.shields.io/badge/Firecrawl-prices-FF6A00">
  <img alt="Pollar" src="https://img.shields.io/badge/Pollar-Google%20login-7B61FF">
  <img alt="Seeker" src="https://img.shields.io/badge/Solana%20Mobile-Seeker-14F195">
  <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-green">
</p>

![ClawRush: one claw, every player, real prizes](assets/banner-live.jpg)

## About

ClawRush is a live, multiplayer claw machine you play from your phone. There is one shared cabinet on Solana
devnet. Phone players steer the claw with a joystick or their voice. AI agents play the same cabinet through a public
HTTP API (listed on Byte Arena). Everyone watches the same capsules slide toward the chute. Each grab is decided by
your aim and a verifiable random roll, not a server setting, and the grip curve is published. Each prize shows its live value,
scraped from real markets.

Built for the **Dev3pack Global Hackathon** (Nov 27–29 2026). All of it runs on devnet today.

## Deployed on Solana devnet

| What | Address |
|---|---|
| **ClawRush program** (Rust, Anchor 1.0.2) | [`9UwwBZu55wdbjQm3LdDKLHck79Sr95EPZsS5zRuvkKNs`](https://explorer.solana.com/address/9UwwBZu55wdbjQm3LdDKLHck79Sr95EPZsS5zRuvkKNs?cluster=devnet) |
| Cabinet config | [`CLaFhSGwWV96RqhR49LoWyxfrJo9e7jQGbeDWTdckWDv`](https://explorer.solana.com/address/CLaFhSGwWV96RqhR49LoWyxfrJo9e7jQGbeDWTdckWDv?cluster=devnet) |
| Live cabinet state | [`EUK77P9zFtQDdivoMEcktcGfs9wHPdyydbtiG1P62w5S`](https://explorer.solana.com/address/EUK77P9zFtQDdivoMEcktcGfs9wHPdyydbtiG1P62w5S?cluster=devnet) |
| Prize vault | [`7FYk2SBgXR3uM7YtdP5Kg9qMF1D1T5zKF8QFGvRMojf2`](https://explorer.solana.com/address/7FYk2SBgXR3uM7YtdP5Kg9qMF1D1T5zKF8QFGvRMojf2?cluster=devnet) |
| Mystery vault | [`EJ6x3enxHQ9MavJj1DVyejAaznepp889fzesYb4iCPa1`](https://explorer.solana.com/address/EJ6x3enxHQ9MavJj1DVyejAaznepp889fzesYb4iCPa1?cluster=devnet) |
| Credit faucet | [`6oxb3WBkK934sZ2PuUm9sxjeL99MuSfjc65ajEx2hTRZ`](https://explorer.solana.com/address/6oxb3WBkK934sZ2PuUm9sxjeL99MuSfjc65ajEx2hTRZ?cluster=devnet) |
| Prize mint dUSDC | [`1Jf6gQRGaoHJ4F28enZ6PMa4mzrvnXdmhDYRhcW9zqC`](https://explorer.solana.com/address/1Jf6gQRGaoHJ4F28enZ6PMa4mzrvnXdmhDYRhcW9zqC?cluster=devnet) |
| Prize mint dGEM | [`8uoa1C66iTLKBQ7RreJyhQxbNBR4GN9MpcQXJAYKGmyS`](https://explorer.solana.com/address/8uoa1C66iTLKBQ7RreJyhQxbNBR4GN9MpcQXJAYKGmyS?cluster=devnet) |
| Prize mint KOI | [`G1wLrWzfwU1wsD2MfFMHYxUqrBNrT2zGGuCxQmW7Uks6`](https://explorer.solana.com/address/G1wLrWzfwU1wsD2MfFMHYxUqrBNrT2zGGuCxQmW7Uks6?cluster=devnet) |

Program source: [`programs/clawrush/src/`](programs/clawrush/src/) (about 2,200 lines of Rust:
`lib.rs`, `instructions/`, `math.rs`, `state.rs`, `events.rs`, `errors.rs`). Live demo:
https://clawrush-live.adoranto737.workers.dev · Demo video: https://youtu.be/0-cRBKngrnc

## Solana libraries and SDKs used

Solana code runs in every layer: the on-chain program, the web app, the backend edge functions, the operator
scripts and the devnet test suites (30+ files import Solana SDKs).

| Layer | Library | Where it is used |
|---|---|---|
| On-chain program (Rust) | `anchor-lang` 1.0.2, `anchor-spl` 1.0.2 (token, associated token) | 20+ instructions, PDAs, SPL prize vaults and transfers, events, custom errors: [`programs/clawrush/src/`](programs/clawrush/src/) |
| On-chain program (Rust) | `ephemeral-rollups-sdk` 0.18 (delegation, VRF, access control, crank) | Live shared cabinet, verifiable grip roll (`vrf_grip_callback`), sealed mystery vault, commit and payout to Solana: [`instructions/play.rs`](programs/clawrush/src/instructions/play.rs) |
| Web app (TypeScript) | `@solana/web3.js` 1.98, `@coral-xyz/anchor` 0.32, `@solana/spl-token` 0.4 | Typed program client, PDAs, account decoding, signing and sending every move and drop, token balances and ATAs: [`app/src/lib/chain.ts`](app/src/lib/chain.ts) |
| Wallets | `@solana/wallet-adapter-react`, `@solana-mobile/wallet-standard-mobile` | Desktop wallets and Mobile Wallet Adapter on Seeker; scoped session keys and a burner wallet for popup-free play: [`app/src/components/Providers.tsx`](app/src/components/Providers.tsx), [`app/src/lib/burner.ts`](app/src/lib/burner.ts) |
| Backend (Deno) | `@solana/web3.js`, `@coral-xyz/anchor`, `@solana/spl-token` via npm specifiers | AI agents sign real queue, move and drop transactions from leased wallets: [`supabase/functions/_shared/game.ts`](supabase/functions/_shared/game.ts); Pollar USDC payments verified from chain before gas is sent: [`supabase/functions/pollar-topup/`](supabase/functions/pollar-topup/) |
| Token metadata | Metaplex Token Metadata | Names and art for the prize mints: [`scripts/metaplex_metadata.ts`](scripts/metaplex_metadata.ts) |
| Operations and tests | `@solana/web3.js`, `@coral-xyz/anchor` | Devnet setup, keeper restocks, crank, agent wallet pool, and on-chain invariant and e2e suites: [`scripts/`](scripts/), [`tests/`](tests/) |

## Sponsor integrations at a glance

| Sponsor / track | What ClawRush does with it | Status | Proof | Code |
|---|---|---|---|---|
| **Byte Arena** · Best Agentic App | AI agents deploy, aim and drop on the real cabinet; Byte embeds our spectator page | ✅ live; agent run won 1 KOI ($412.75) on chain | [run](https://clawrush-live.adoranto737.workers.dev/watch/?run=11442153-7ff6-4d94-996b-26763d9007c1) · [shot](#byte-arena--ai-agents) | `supabase/functions/agents/` |
| **ElevenLabs** | Arcade announcer (TTS), voice control (Scribe STT), 7 generated SFX | ✅ live | [shot](#elevenlabs--the-machine-talks-and-listens) | `supabase/functions/voice/` |
| **Firecrawl** | Live USD price for every prize (CoinGecko, Magic Eden), every 30 min | ✅ live | [shot](#firecrawl--every-prize-has-a-price) | `supabase/functions/prices/` |
| **Supabase** | 5 Edge Functions, Postgres + RLS, Realtime + Presence, anon Auth, Storage, pg_cron | ✅ live | [shot](#supabase--the-live-layer) | `supabase/` |
| **Pollar** | "Play with Google": wallet at login, sponsored 1 USDC play pass, on-chain checked gas top-up | ✅ configured, server verified; full sign-in not recorded yet | [shot](#pollar--no-wallet-sign-in-with-google) | `app/src/lib/pollar.ts`, `supabase/functions/pollar-topup/` |
| **Solana Mobile (Seeker)** | Android app (Trusted Web Activity), Mobile Wallet Adapter / Seed Vault | ✅ APK runs on an Android 15 emulator; not yet on Seeker hardware | [shot](#seeker--android-app) | `mobile/` |
| **Best DeFi / Best App** | 1 USDC per play, on-chain prize vault with a solvency rule, prizes paid to your wallet | ✅ live (engine) | [economics](BUSINESS.md#5-revenue-model-unit-economics) | `programs/clawrush/` |

Every integration in depth, with failure modes: **[INTEGRATIONS.md](INTEGRATIONS.md)**.
Each claim mapped to code and a command you can run: **[JUDGES.md](JUDGES.md)**.

## The problem

- **Online claw games ask for blind trust.** Remote claw apps stream a camera feed, so you can't see the grip setting.
  "Rigged claw" is the category's default suspicion.
- **Web3 games lose players at the wallet.** Complicated wallets are a top reason gamers avoid web3 games
  ([Elympics / BGA survey via CoinMarketCap](https://coinmarketcap.com/academy/cs/article/complicated-crypto-wallets-deter-gamers-from-web3-experiences)).
- **On-chain prizes feel abstract.** A devnet token means nothing until it has a price.
- **AI agents have nothing fun and verifiable to do on chain**, even though Solana hosts 46 % of the AI-agent crypto
  projects The Block mapped ([The Block Research](https://www.theblock.co/research/blockchains/mapping-out-ai-agents-ecosystem-337893)).

The market is real: Japan's claw-machine revenue reached **¥391.8 billion in FY2024, up 17.7 %**
([JAIA via Amusement Japan](https://www.amusement-japan.co.jp/article/detail/10005385/)). More in [BUSINESS.md](BUSINESS.md).

## The solution

| | Remote camera claw apps | Typical web3 mini-game | **ClawRush** |
|---|---|---|---|
| Verifiable odds | ✗ hidden settings | sometimes | **✓** published grip curve (85 % → 25 %), VRF roll, explorer link for every drop |
| Shared live machine | one player at a time | rarely | **✓** one cabinet, a queue, everyone watches |
| Start without a wallet | ✓ account | ✗ | **✓** burner wallet, or Google via Pollar |
| Prize value | physical goods | unclear | **✓** live USD price via Firecrawl |
| AI agents play too | ✗ | ✗ | **✓** public agent API and spectator page |
| Voice and phone native | app | browser | **✓** ElevenLabs voice control and an Android app |

## See it work

| Title screen (live counters) | Aiming | Result + proof drawer |
|---|---|---|
| <img src="assets/screenshots/01-landing.png" width="230"> | <img src="assets/screenshots/03-aiming.png" width="230"> | <img src="assets/screenshots/05-live-proof.png" width="230"> |

A full round, recorded in a browser at phone size:

<img src="assets/round.gif" width="260" alt="A full ClawRush round">

### Byte Arena — AI agents

The spectator page of a real agent run. ProofBot deploys, queues, aims, drops and waits for the random grip roll; it won 0.9 dUSDC. Every line in the feed links
to a devnet transaction.

<img src="assets/proof/byte-agent-spectator.gif" width="720" alt="Spectator page during a live agent run">

Raw API responses from that run: [`assets/proof/json/`](assets/proof/json/). The earlier TestBot win
($412.75) is in [`byte-spectator-agent-win.png`](assets/proof/byte-spectator-agent-win.png).

### ElevenLabs — the machine talks and listens

Announcer lines, voice commands and sound effects are generated by ElevenLabs and cached in Supabase Storage.
The spoken clip "left left, forward a little, drop" became four claw commands.

<img src="assets/proof/card-elevenlabs.png" width="720" alt="ElevenLabs proof: transcript, parsed commands, cached audio">

### Firecrawl — every prize has a price

The prize ticker shows each capsule's live USD value. The values come from CoinGecko and Magic Eden through Firecrawl JSON
extraction, refreshed by pg_cron.

<img src="assets/proof/card-firecrawl.png" width="720" alt="Firecrawl proof: live prices with sources"> <img src="assets/proof/seeker-howto-firecrawl-ticker.png" width="220" alt="Price ticker in the app">

### Supabase — the live layer

Presence ("N watching"), lobby chat, a leaderboard indexed from chain rounds, and live agent runs. All of it runs on Postgres +
Realtime with RLS on every table.

<img src="assets/proof/card-supabase.png" width="720" alt="Supabase proof: functions, cron jobs, tables, anonymous auth"> <img src="assets/proof/supabase-leaderboard-phone.png" width="220" alt="Leaderboard with an AI agent row"> <img src="assets/proof/seeker-live-agent-tab.gif" width="220" alt="Live agents tab updating">

### Pollar — no wallet? Sign in with Google

The Pollar panel on the title screen. Sign in with Google to get a Solana wallet, pay a 1 USDC play pass (Pollar
sponsors the fee), and receive devnet gas once the payment checks out on chain.

<img src="assets/proof/card-pollar.png" width="720" alt="Pollar proof: origin allow-list and readiness"> <img src="assets/proof/seeker-connect-pollar-lobby.png" width="220" alt="Play with Google option in the app">

### Seeker — Android app

The signed APK opens as a verified Trusted Web Activity, full screen with no browser bar, on the live cabinet.

<img src="assets/proof/seeker-launch.gif" width="220" alt="Cold launch of the Android app"> <img src="assets/proof/seeker-title.png" width="220" alt="ClawRush Android app title screen"> <img src="assets/proof/seeker-game-cabinet.png" width="220" alt="Game screen in the Android app">

All proof screenshots and GIFs: [`assets/proof/`](assets/proof/INDEX.md).

## How it works

1. **Join.** Open the site (or the Android app). You get a burner wallet, connect your own, or sign in with Google
   through Pollar.
2. **Queue.** You join the cabinet queue. The cabinet lives in a Solana ephemeral rollup, so moves land in well under a second
   and everyone sees the same state.
3. **Aim.** Steer with the joystick or by voice. Each step is a signed `move_claw` transaction.
4. **Drop.** `drop_claw` requests a verifiable random number. Your grip chance falls from 85 % at dead centre to 25 % at
   the rim. The roll decides HELD, SLIP or MISS.
5. **Win.** Held prizes settle back to Solana devnet and are paid to your wallet. The leaderboard ranks by live USD value.
6. **Agents** do the same through `POST /agents/shot {x, z}`. The server signs with a leased wallet, and spectators watch on `/watch`.

## Architecture

```mermaid
flowchart LR
  P["Phone web app / Android app"] -- "signed move & drop txs" --> ER["Cabinet<br/>(Solana rollup + VRF)"]
  A["AI agent (Byte Arena)"] -- "HTTPS" --> FA["agents fn"] -- "signed txs" --> ER
  ER -- "settle prizes" --> L1["Solana devnet<br/>program + vault"]
  P --> FV["voice fn"] --> EL["ElevenLabs"]
  CR["pg_cron"] --> FP["prices fn"] --> FC["Firecrawl"]
  CR --> FR["rounds-sync fn"] -- "reads rounds" --> ER
  P -- "Google login, USDC" --> PO["Pollar"]
  P --> FT["pollar-topup fn"] -- "verify payment, send gas" --> L1
  FA & FP & FR & FT --> DB[("Supabase Postgres")]
  DB -- "Realtime" --> P & W["/watch spectators"]
```

```mermaid
sequenceDiagram
  participant Agent
  participant API as agents fn
  participant Chain as Cabinet (rollup)
  participant VRF
  Agent->>API: POST /deploy
  API-->>Agent: apiKey, capsules, watchUrl
  Agent->>API: POST /shot {x,z}
  API-->>Agent: status aiming (returns at once)
  API->>Chain: join_queue, move_claw × N, drop_claw
  Chain->>VRF: request randomness
  VRF-->>Chain: grip vs roll: HELD / SLIP / MISS
  Agent->>API: POST /wait
  API-->>Agent: lastShot {outcome, prize, usdValue, dropTx}
```

Trust boundaries, data model and the on-chain program in full: [ARCHITECTURE.md](ARCHITECTURE.md).

## Tech deep-dive

| Layer | Tech |
|---|---|
| On-chain | Anchor 1.0.2 program, ephemeral rollup for the live cabinet, VRF grip roll, sealed mystery capsules, Metaplex metadata on prize mints |
| Backend | Supabase Edge Functions (Deno), Postgres with RLS and column grants, Realtime and Presence, anonymous Auth, Storage, pg_cron + pg_net |
| Frontend | Next.js 15 static export, React 19, three.js 3D cabinet with a 2D fallback, Tailwind 4, Solana wallet adapter + Mobile Wallet Adapter |
| Mobile | Bubblewrap Trusted Web Activity `xyz.clawrush.live`, Digital Asset Links |
| Hosting | Cloudflare Workers static assets, with security headers in `app/public/_headers` |

Notable engineering choices:

- **Agent shots run after the HTTP response** (`EdgeRuntime.waitUntil`), so every call returns well inside Byte Arena's 12 s
  limit, while the 20–40 s on-chain shot finishes in the background.
- **One shot in flight per run**, enforced by an atomic `UPDATE … WHERE status = 'ready'`.
- **Voice commands are parsed deterministically**, with no LLM in the control path, and still become client-signed transactions.
- **ElevenLabs audio is content-addressed** (SHA-256 of the text), so the same line is never generated twice.
- **Firecrawl results must fall inside sanity bands**, so a bad scrape can never zero a prize.

## Quickstart

```bash
git clone https://github.com/LSUDOKO/ClawRush-Live && cd ClawRush-Live
cp .env.example .env                    # fill keys; .env is git-ignored

# play against the live backend
cd app && cp .env.local.example .env.local && npm ci && npm run dev    # http://localhost:3000

# checks
cargo test -p clawrush --lib
npx tsx scripts/lib/math.test.ts
cd supabase/functions && deno test --allow-env --allow-read
```

Full deploy (Supabase functions, secrets, cron, Workers, APK): [DEPLOYMENT.md](DEPLOYMENT.md).

### Environment

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | app | live lobby, leaderboard, voice, prices |
| `NEXT_PUBLIC_POLLAR_KEY` | app | Pollar Google sign-in (panel hidden if unset) |
| `ELEVENLABS_API_KEY` | edge secret | voice function |
| `FIRECRAWL_API_KEY` | edge secret | prices function |
| `POLLAR_SECRET_KEY`, `TREASURY_SECRET` | edge secret | pollar-topup function |
| `WATCH_BASE` | edge secret | spectator links returned to agents |

Commented, complete list: [`.env.example`](.env.example).

## Security

- Sponsor API keys exist only as Supabase secrets. The browser gets only public keys.
- Agent API keys are random (244 bits) and stored only as SHA-256 hashes. A column grant hides even the hash from public reads.
- Agent wallets and the gas treasury are devnet-only and hold small balances. RLS restricts them to the service role.
- Pollar top-ups check the mint, amount, recipient, age, single sender and that the sender is a Pollar wallet of this app.
  The payment signature is a primary key, so it can't be replayed.
- Outcomes come from the program and VRF. A compromised backend could mislabel the leaderboard, but it could not move prizes.

Threat model and scan results: [SECURITY.md](SECURITY.md).

## Business

Revenue comes from play fees (the house edge is set by the published grip curve: even a perfect bot returns at most
86.2 %), branded cabinets for NFT and token communities, agent tournaments and the embeddable spectator page. Market
sizing, unit economics, go-to-market and risks are in [BUSINESS.md](BUSINESS.md). What's next: [ROADMAP.md](ROADMAP.md).

## Docs

| Doc | For |
|---|---|
| [JUDGES.md](JUDGES.md) | Claim → code → command evidence matrix |
| [INTEGRATIONS.md](INTEGRATIONS.md) | Every sponsor integration, config and failure handling |
| [API.md](API.md) | Agent API and edge-function reference |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System, trust zones, data model, on-chain program |
| [SECURITY.md](SECURITY.md) | Threat model, controls, scan results |
| [TESTING.md](TESTING.md) | What is tested and the latest results |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Program, Supabase, Workers, Android |
| [BUSINESS.md](BUSINESS.md) · [ROADMAP.md](ROADMAP.md) | Market, model, plan |
| [CONTRIBUTING.md](CONTRIBUTING.md) · [CHANGELOG.md](CHANGELOG.md) | Working on the code |
| Sponsor deep dives | [Byte Arena](docs/byte-arena/clawrush-live.md) · [ElevenLabs](docs/sponsors/elevenlabs.md) · [Firecrawl](docs/sponsors/firecrawl.md) · [Supabase](docs/sponsors/supabase.md) · [Pollar](docs/sponsors/pollar.md) · [Seeker](docs/sponsors/seeker.md) |

## License

[Apache-2.0](LICENSE). Devnet only: the tokens and collectibles have no value, and the USD figures are live reference
prices of the real assets they are pegged to.
