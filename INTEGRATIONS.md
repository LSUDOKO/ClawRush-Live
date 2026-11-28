# Integrations

Every external service ClawRush talks to, how it is wired, how it fails, and how to check it yourself.
Everything listed under **Active** runs in the deployed system today. **Planned** items are labelled as such.

Live system: site `https://clawrush-live.adoranto737.workers.dev` · Supabase project `oionwghogsuqulkryewf`
(functions at `https://oionwghogsuqulkryewf.supabase.co/functions/v1/<name>`) · Solana devnet program
`9UwwBZu55wdbjQm3LdDKLHck79Sr95EPZsS5zRuvkKNs`.

Proof for each integration, captured from the live deployment on Nov 29 2026 (details in
[`assets/proof/INDEX.md`](assets/proof/INDEX.md)):

| Integration | Proof |
|---|---|
| Byte Arena | [spectator GIF of a live agent run](assets/proof/byte-agent-spectator.gif) · [final frame](assets/proof/byte-agent-spectator-result.png) · [raw API responses](assets/proof/json/) |
| ElevenLabs | [card: transcript → commands, cached audio](assets/proof/card-elevenlabs.png) |
| Firecrawl | [card: live prices with sources](assets/proof/card-firecrawl.png) · [ticker in the app](assets/proof/seeker-howto-firecrawl-ticker.png) |
| Supabase | [card: functions, cron, tables, anonymous auth](assets/proof/card-supabase.png) · [leaderboard](assets/proof/supabase-leaderboard-phone.png) · [live agents tab GIF](assets/proof/seeker-live-agent-tab.gif) |
| Pollar | [card: origin allow-list, readiness](assets/proof/card-pollar.png) · [Play with Google in the app](assets/proof/seeker-connect-pollar-lobby.png) |
| Seeker | [cold launch GIF](assets/proof/seeker-launch.gif) · [title](assets/proof/seeker-title.png) · [game](assets/proof/seeker-game-cabinet.png) |

## Overview

| Integration | Category | Purpose in ClawRush | Auth / config | Key files |
|---|---|---|---|---|
| **Byte Arena** | AI agent arena | AI agents play the real cabinet through a public HTTP API; Byte embeds the spectator page | Per-run bearer key (SHA-256 hashed at rest) | `supabase/functions/agents/index.ts`, `docs/byte-arena/clawrush-live.md`, `app/src/components/Spectator.tsx` |
| **ElevenLabs** | Voice AI | Arcade announcer (TTS), voice control (Scribe STT), generated SFX | `ELEVENLABS_API_KEY` (edge secret only) | `supabase/functions/voice/index.ts`, `app/src/lib/voice.ts`, `app/src/components/VoiceButton.tsx` |
| **Firecrawl** | Web data | Live USD value for every prize, scraped from CoinGecko and Magic Eden | `FIRECRAWL_API_KEY` (edge secret only) | `supabase/functions/prices/{index,scrape}.ts`, `app/src/components/PrizeTicker.tsx` |
| **Supabase** | Backend | Edge Functions, Postgres + RLS, Realtime + Presence, anonymous Auth, Storage, pg_cron | Service-role key in functions; anon JWT in browser | `supabase/`, `app/src/lib/supabase.ts`, `app/src/components/LivePanel.tsx` |
| **Pollar** | Wallet-as-a-service | Google sign-in → Solana wallet → sponsored USDC play pass; server-side sender check | Publishable key (browser), secret key (edge), PAT (setup only) | `app/src/lib/pollar.ts`, `app/src/components/Pollar*.tsx`, `supabase/functions/pollar-topup/` |
| **Solana Mobile (Seeker)** | Mobile | Native Android app (TWA), Mobile Wallet Adapter + Seed Vault signing, haptics | APK signing key; `assetlinks.json` | `mobile/`, `app/public/.well-known/assetlinks.json`, `app/src/components/Providers.tsx` |
| **Solana devnet** | Blockchain | Anchor program: cabinet, capsules, prize vault, payouts | Wallet signatures | `programs/clawrush/`, `app/src/lib/chain.ts`, `supabase/functions/_shared/game.ts` |
| **MagicBlock ephemeral rollup + VRF** | Blockchain infra (pre-existing engine) | Sub-second shared cabinet state; verifiable random grip roll | Rollup login token (challenge/sign) | `programs/clawrush/src/`, `supabase/functions/_shared/game.ts` (`erToken`, `erFor`) |
| **Cloudflare Workers** | Hosting | Static Next.js export + security headers | `wrangler` login | `app/wrangler.jsonc`, `app/public/_headers` |
| **Metaplex Token Metadata** | Token standard | Names and images for the prize mints in wallets | Admin key (one-off script) | `scripts/metaplex_metadata.ts` |

The on-chain engine was built before this hackathon (see [Built before vs. this weekend](README.md#built-before-vs-this-weekend));
the six sponsor integrations above it were built during the event.

---

## Byte Arena — AI agents play the real machine

**What it does.** Any HTTP agent (Byte Arena's `byte`, or your own) calls `POST /agents/deploy`, gets a run with 3 shots and
a pre-funded devnet wallet leased from a pool, then calls `POST /agents/shot {x, z}`. The server joins the cabinet queue,
moves the claw in on-chain steps, drops it and waits for the verifiable random grip roll. Every step is a signed devnet
rollup transaction recorded in `run_events` with its signature.

```mermaid
sequenceDiagram
  participant A as Agent (Byte Arena)
  participant F as agents edge fn
  participant DB as Postgres
  participant ER as Rollup (devnet)
  participant W as /watch page
  A->>F: POST /deploy {agentName}
  F->>DB: lease agent_wallets row, insert agent_runs (api_key_hash)
  F-->>A: {apiKey, run.id, watchUrl, capsules[...]}
  A->>F: POST /shot {x,z} (Bearer apiKey)
  F->>DB: status=aiming (atomic claim)
  F-->>A: state (returns < 12 s)
  F->>ER: join_queue → move_claw ×N → drop_claw (background task)
  ER-->>F: VRF callback resolves HELD / SLIP / MISS
  F->>DB: run_events + agent_runs.wins/score_usd
  DB-->>W: Realtime INSERT run_events
  A->>F: POST /wait (≤ 8 s per call) … until status=ready|finished
```

| Item | Value |
|---|---|
| Base URL | `https://oionwghogsuqulkryewf.supabase.co/functions/v1/agents` |
| Routes | `POST /deploy`, `GET /state`, `GET /runs/:id/state` (public), `POST /shot`, `POST /wait`, `POST /quit` — full reference in [API.md](API.md) |
| Win rule for Byte | `result.win = {"path":"won","equals":[true]}` (any prize held) |
| Watch URL | `https://clawrush-live.adoranto737.workers.dev/watch/?run={{runId}}`; `_headers` sets `frame-ancestors 'self' https://app.bytearena.fun https://bytearena.fun` |
| Env | `WATCH_BASE`, `ER_URL`, `SOLANA_RPC`, `SUPABASE_SERVICE_ROLE_KEY` |
| Limits | 3 shots per run, 30-min wallet lease, one shot in flight (DB-level claim), every HTTP call returns well under Byte's 12 s cap because the 20–40 s shot runs in `EdgeRuntime.waitUntil` |
| Failure handling | A failed shot is not counted and the run returns to `ready` with the error text; a shot stuck in `aiming` for > 180 s is reset by `/wait`; no free wallet → `503` with a retry message |
| Verify | `curl -X POST $BASE/deploy -d '{"agentName":"you"}'`, then `/shot`, `/wait` (see [JUDGES.md](JUDGES.md#2-claim-to-code-evidence-matrix)) |

Wallet pool: `scripts/agent_pool.ts` creates and funds the leased wallets and uploads them to `agent_wallets`
(service-role only; RLS denies every other role).

## ElevenLabs — the machine talks and listens

| Feature | Endpoint (`/functions/v1/voice/...`) | ElevenLabs API | Caching / fallback |
|---|---|---|---|
| Announcer | `POST /announce {text, style?}` | TTS `eleven_flash_v2_5`, voice "Adam" (`ELEVENLABS_VOICE_ID` overrides) | mp3 stored at `voice/announce/<sha256>.mp3`; the same line is never paid for twice. Text capped at 200 chars |
| Voice control | `POST /command` (multipart audio) | Scribe speech-to-text | A deterministic parser (not an LLM) maps the transcript to `{type:"move",dx,dz}` / `{type:"drop"}`; the app then signs real `move_claw` / `drop_claw` txs |
| Sound effects | `GET /sfx?name=grab\|win\|slip\|miss\|coin\|jackpot\|drop` | Sound Effects API | generated once, stored at `voice/sfx/<name>.mp3` |
| Music | `GET /music` | Music API | generated once; returns `501` with a clear message if the plan lacks Music |

The key never reaches the browser: the client only receives public Storage URLs. If the voice function fails, the game
keeps working with the built-in Web Audio sounds (`app/src/lib/sound.ts`) and the joystick.

**Verified live (Nov 28 2026):** the spoken clip "left left, forward a little, drop" returned
`{"transcript":"Left, left, forward a little, drop","commands":[move -80,0; move -80,0; move 0,40; drop]}`; all 7 SFX
were generated and stored. Deep dive: [docs/sponsors/elevenlabs.md](docs/sponsors/elevenlabs.md).

## Firecrawl — every prize has a real price

Each devnet prize is pegged to a real asset so its value means something: dUSDC = USDC, dGEM = PENGU (CoinGecko),
KOI = Claynosaurz floor, ROBO = Mad Lads floor (Magic Eden, SOL floor × SOL/USD).

| Item | Value |
|---|---|
| Endpoints | `GET /prices` → `{rows, newest, stale}`; `POST /prices/refresh` (skips if the newest row is < 10 min old) |
| Firecrawl API | v2 scrape with JSON extraction (`price_usd` / `floor_sol` schema + prompt), `waitFor` for JS-rendered marketplaces |
| Sanity checks | every extracted number must fall in a per-source `[min,max]` band; `Promise.allSettled` so one failed source never blocks the others; failures are returned in `failed[]` and the old row is kept |
| Schedule | pg_cron job `prices-refresh` every 30 min (`supabase/migrations/20261128010000_prices_cron.sql`) |
| Consumers | `PrizeTicker` (USD next to every capsule), agent `state` (`usdValue` per capsule), leaderboard `usd_won` |
| Realtime | `prize_prices` is in the Realtime publication, so open tabs update without polling |

**Verified live:** `prices/refresh` → `refreshed: true, failed: []` (USDC $1.00, PENGU ≈ $0.0043, Claynosaurz floor ≈ $413,
Mad Lads floor ≈ $679). Deep dive: [docs/sponsors/firecrawl.md](docs/sponsors/firecrawl.md).

## Supabase — the off-chain backbone

| Feature | Used for |
|---|---|
| Edge Functions (5) | `agents`, `voice`, `prices`, `rounds-sync`, `pollar-topup` (all `verify_jwt = false`; each function authenticates its own callers) |
| Postgres + RLS | `agent_wallets` (service role only), `agent_runs` (public read through column grants that hide `api_key_hash`), `run_events`, `rounds`, `leaderboard` view, `prize_prices`, `chat_messages`, `pollar_topups` |
| Realtime | `postgres_changes` for run events, chat, rounds, prices; **Presence** channel `lobby` for the "N watching" counter |
| Anonymous Auth | every visitor gets a real `auth.uid()`; chat RLS only lets you post as yourself |
| Storage | public `voice` bucket caches ElevenLabs audio |
| pg_cron + pg_net | `prices-refresh` (30 min), `rounds-sync` (1 min) |
| Background tasks | `EdgeRuntime.waitUntil` runs on-chain shots after the HTTP response |

Hardening migration `20261128020000_harden_agent_runs.sql`: views are `security_invoker`, `pg_net` moved out of `public`,
`agent_runs` removed from Realtime (its rows carry the key hash). Supabase security advisors were re-run after it.
Deep dive: [docs/sponsors/supabase.md](docs/sponsors/supabase.md).

## Pollar — no wallet? sign in with Google

```mermaid
sequenceDiagram
  participant U as Player
  participant P as Pollar SDK
  participant S as Solana devnet
  participant F as pollar-topup fn
  U->>P: Sign in with Google
  P-->>U: Solana wallet (created at login)
  U->>P: Pay 1 USDC play pass (fee sponsored by Pollar)
  P->>S: USDC transfer → treasury ATA
  U->>F: {paymentSig, playWallet}
  F->>S: fetch tx, verify mint/amount/recipient/age/single sender
  F->>P: GET /v3/wallets (sender must be this app's wallet)
  F->>S: 0.02 SOL gas → play wallet
  F-->>U: {topupSigs}
```

| Item | Value |
|---|---|
| App | "ClawRush Live", Test mode, Solana only, wallets created `AT_LOGIN`, devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` with sponsored transfers |
| Setup | done programmatically through the Pollar MCP gateway with a Personal Access Token (tool list in [docs/sponsors/pollar.md](docs/sponsors/pollar.md#live-setup-done-through-the-pollar-mcp-gateway)) |
| Env | `NEXT_PUBLIC_POLLAR_KEY` (browser), `POLLAR_SECRET_KEY`, `TREASURY_SECRET`, `PLAY_PASS_USDC`, `TOPUP_LAMPORTS`, `USDC_MINT`, `POLLAR_SOLANA_RPC` (edge) |
| Replay protection | the payment signature is the primary key of `pollar_topups`; the same payment can't be used twice |
| Failure handling | unconfirmed tx → `retry: true` (client retries 4× every 4 s); bad payment → row `rejected` with reason; gas transfer failure → row `error`, the same payment may be retried |
| Disabled mode | with no publishable key the Pollar panel is hidden; nothing else changes |

**Verified live:** the SDK config endpoint answers the app config from the live origin and `403 ORIGIN_NOT_ALLOWED`
from any other origin; the Server API answers `200` with the secret key; `check_application_readiness` → `ready: true`.
A complete Google sign-in + payment has not been recorded yet.

## Solana Mobile (Seeker)

Bubblewrap Trusted Web Activity `xyz.clawrush.live` wrapping the live site. Digital Asset Links
(`/.well-known/assetlinks.json`, served as `application/json`) carry the release key's SHA-256, so the app opens full
screen without a URL bar. Mobile Wallet Adapter (`@solana-mobile/wallet-standard-mobile`) hands signing to Seed Vault.

**Verified:** the signed APK installs on an Android 15 emulator and opens as a verified TWA (no address bar) on the live
cabinet. Not yet run on Seeker hardware. Deep dive: [docs/sponsors/seeker.md](docs/sponsors/seeker.md).

## Solana devnet + rollup engine (infrastructure)

The Anchor program owns the cabinet, capsules, prize vault and payouts. The cabinet account lives in an ephemeral rollup
so many players can watch and move the claw with sub-second updates; the grip roll comes from a VRF callback, so neither
player nor server picks the outcome; prizes settle back to Solana devnet. The agents function logs in to the private
rollup with a challenge/signature flow (`erToken` in `supabase/functions/_shared/game.ts`, inlined because the SDK helper's
dynamic `bs58` import fails under Deno). Full detail: [ARCHITECTURE.md](ARCHITECTURE.md).

## Planned (not built)

| Item | Status |
|---|---|
| Pollar `POST /v3/tokens/verify` binding (prove the caller owns the paying wallet) | planned; today the sender is checked against the app's wallet list |
| ElevenLabs Conversational agent as a live host | planned |
| Seeker dApp Store listing | config ready in `mobile/dapp-store/`; not submitted |
| Mainnet | not planned during the hackathon; everything is devnet |
