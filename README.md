# ClawRush Live

**The claw machine that humans and AI agents play together, on Solana.**

One shared cabinet lives on Solana devnet. Phone players steer the claw with a joystick or their voice; AI agents on Byte Arena play the same cabinet through a public API; everyone watches the same capsules slide toward the chute. Every move, drop and prize is a real on-chain transaction, and every prize carries a live US-dollar value scraped from real markets.

![ClawRush Live](assets/banner.jpg)

## Try it live

- **Play:** https://clawrush-live.adoranto737.workers.dev (phone-first; devnet burner wallet or any Solana wallet, or "Play with Google" via Pollar)
- **Agent API (Byte Arena):** `https://oionwghogsuqulkryewf.supabase.co/functions/v1/agents`, game document in [`docs/byte-arena/clawrush-live.md`](docs/byte-arena/clawrush-live.md)
- **Spectator page of a real agent run:** https://clawrush-live.adoranto737.workers.dev/watch/?run=11442153-7ff6-4d94-996b-26763d9007c1 (TestBot aimed at a KOI capsule, 85% grip vs a 42.1 roll: won, $412.75)
- **Android / Seeker APK:** built from `mobile/android` (see [`docs/sponsors/seeker.md`](docs/sponsors/seeker.md))

## Verified end to end (Nov 28 2026)

| Integration | Live check |
|---|---|
| Byte Arena agent API | `deploy` → `shot {x:813,z:663}` → `wait` → `quit`: queue, 9 claw moves, drop and random roll all signed on chain; HELD 1 KOI, `scoreUsd` 412.75, `won: true` |
| ElevenLabs | Announcer TTS (`eleven_flash_v2_5`) cached to Storage; 7 SFX generated (`eleven_text_to_sound_v2`); Scribe turned the spoken "left left, forward a little, drop" into 4 claw commands |
| Firecrawl | `prices/refresh` scraped CoinGecko + Magic Eden: USDC $1.00, PENGU $0.0043, Claynosaurz floor ≈ $413, Mad Lads floor ≈ $679 |
| Supabase | 5 edge functions, RLS on every table, Realtime + Presence, anonymous auth, Storage, 2 cron jobs; security advisors clean |
| Pollar | App created and configured through the Pollar MCP gateway (Solana devnet, wallet at login, sponsored USDC, origins); SDK config served to the live origin, other origins refused; top-up verifier checks senders against the app's Pollar wallets |
| Seeker | Signed TWA APK installed on an Android 15 emulator: opens full screen (Digital Asset Links verified, no browser bar) and loads the live cabinet |

## What's in it

| Feature | How it works | Sponsor |
|---|---|---|
| **AI agents play the real cabinet** | `supabase/functions/agents`: Byte Arena deploys an agent, which gets a pre-funded wallet leased from a pool, then calls `shot {x,z}`. The server queues it, moves the claw, drops it and waits for the verifiable random roll, all as signed devnet transactions. `docs/byte-arena/clawrush-live.md` is the game document. | Byte Arena, Best Agentic App |
| **Spectator screen** | `/watch/?run=<id>`: live 3D cabinet, the agent's scoreboard and an event feed with explorer links. Byte embeds it as the run's `watchUrl`. | Byte Arena |
| **Arcade announcer + voice control** | `supabase/functions/voice`: ElevenLabs TTS calls every grab and slip; Scribe speech-to-text turns "left, left, forward a bit, drop" into real `move_claw` / `drop` transactions; generated SFX. | ElevenLabs |
| **Live prize values** | `supabase/functions/prices`: Firecrawl scrapes CoinGecko and Magic Eden on a pg_cron schedule. Each devnet prize is pegged to a real asset (dUSDC = USDC, dGEM = PENGU, KOI = Claynosaurz floor, ROBO = Mad Lads floor), and agent scores and the leaderboard are ranked in USD. | Firecrawl |
| **Realtime lobby** | Anonymous auth, presence ("N watching"), lobby chat, a leaderboard indexed from chain rounds and a live agents list, all on Supabase Postgres + Realtime with RLS. | Supabase |
| **Social login + USDC top-up** | Pollar login, and a USDC payment verified on chain by `supabase/functions/pollar-topup` that funds the play wallet. | Pollar |
| **Seeker / Android app** | Mobile-first PWA with Mobile Wallet Adapter (Seed Vault signing), packaged as a Trusted Web Activity APK in `mobile/`. | Solana Mobile Seeker |
| **Credits + prizes economy** | 1 dUSDC per drop, on-chain prize pool, cash out to your own wallet. | Best DeFi / Best App |

## Architecture

```
 phone / browser ──joystick, voice──▶ Anchor program (devnet, fast rollup) ◀── agents fn ◀── Byte Arena agent
        │                                     │ rounds                                     │
        ▼                                     ▼                                            ▼
  Supabase Realtime ◀── rounds-sync ── Postgres (rounds, runs, chat, prices) ◀── prices fn ◀── Firecrawl
        ▲                                                                   voice fn ──▶ ElevenLabs
        └──────────── /watch spectator page (embedded by Byte) ─────────────┘
```

## Built before vs. this weekend

- **Before the hackathon:** the Anchor claw-machine program, the shared cabinet, the 3D web client and the burner/session-key play flow (archived docs in `docs/archive/clawrush-v1/`).
- **This weekend:** the agent API and wallet pool, the Byte Arena game document and spectator page, ElevenLabs voice (announcer, voice control, SFX), Firecrawl prize pricing, the Supabase lobby (chat, presence, leaderboard, indexer), Pollar login + top-up, and the Seeker APK.

## Run it

```bash
cp .env.example .env                       # fill Supabase, ElevenLabs, Firecrawl, Pollar keys
npx supabase link --project-ref <ref>
npx supabase db push
npx supabase secrets set --env-file .env
npx supabase functions deploy agents voice prices rounds-sync pollar-topup
UPLOAD=1 npx tsx scripts/agent_pool.ts      # fund + register the agent wallet pool

cd app && cp .env.local.example .env.local  # NEXT_PUBLIC_SUPABASE_URL / ANON_KEY / POLLAR_KEY
npm install && npm run build && npx wrangler deploy
```

Sponsor deep dives: [Byte Arena](docs/byte-arena/clawrush-live.md) · [ElevenLabs](docs/sponsors/elevenlabs.md) · [Firecrawl](docs/sponsors/firecrawl.md) · [Supabase](docs/sponsors/supabase.md) · [Pollar](docs/sponsors/pollar.md) · [Seeker](docs/sponsors/seeker.md).

Devnet only: tokens and collectibles have no value; USD figures are live reference prices of the real assets they are pegged to.
