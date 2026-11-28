# Deployment

ClawRush has four parts: an Anchor program on Solana devnet, a cabinet delegated to the MagicBlock TEE Ephemeral
Rollup, a Supabase project (edge functions, Postgres, Realtime, Storage, cron) and a static Next.js app on Cloudflare
Workers, plus an Android TWA. All of it is devnet. Never point any of it at mainnet.

Live: https://clawrush-live.adoranto737.workers.dev · Supabase `oionwghogsuqulkryewf` · program `9UwwBZu55wdbjQm3LdDKLHck79Sr95EPZsS5zRuvkKNs` · cabinet 1
(config `CLaFhSGw…`, state `EUK77P9z…`).

## Secrets

Keypairs live in `keys/` and `~/.config/solana/id.json`. Both are git-ignored (`.gitignore`: `keys/`,
`*keypair*.json`, `id.json`, `.env*`). Never commit, print or paste them. The cabinet authority key is also the
program upgrade key. Give hosted jobs the low-privilege keeper key only.

## Toolchain

Rust 1.93, Solana CLI 4.0.2, anchor-cli 1.2.1 (`anchor-lang` =1.0.2), Node 22. Pins and the reasons for them are in
[docs/DECISIONS.md](docs/DECISIONS.md#toolchain-pinned). If Node fetch or wrangler times out on IPv6:

```bash
export NODE_OPTIONS=--dns-result-order=ipv4first
```

## 1. Program

```bash
anchor build
cargo test -p clawrush --lib
solana program deploy target/deploy/clawrush.so --program-id <program keypair> --url devnet
```

Upgrades keep the same program ID and are additive: the second and third upgrades added instructions without
changing any existing account layout (decisions 22, 23). If the new `.so` is larger than the program data account,
extend it first (`solana program extend <program id> <bytes> --url devnet`). This was needed once: 677,792 >
620,000 bytes, extended by 100,000.

## 2. Cabinet on devnet + ER

```bash
npm install
npx tsx scripts/setup_devnet.ts          # mints, cabinet, vault funding, delegate to TEE ER, seal vault, first restock, test players
npx tsx scripts/crank.ts schedule        # schedule crank_tick on the ER (admin); `tick` and `watch` also exist
npx tsx scripts/set_keeper.ts <pubkey>   # register the low-privilege restock key
npx tsx scripts/metaplex_metadata.ts     # Token Metadata for dGEM, KOI, ROBO
npx tsx scripts/export_app_config.ts     # writes app/src/lib/devnet.json + idl.json (public addresses only)
```

`setup_devnet.ts` is idempotent: progress is stored in `scripts/state.devnet.<cabinet_id>.json` (public addresses
and signatures only), and new player keys go to `keys/<name>.json`. A test cabinet with a small vault, as used by the
invariant suite: `CABINET_ID=2 SMALL_VAULT=1 npx tsx scripts/setup_devnet.ts`.

### Keeping the cabinet stocked

The crank clears idle turns. Restock writes the private vault, so it needs the authority or the keeper key:

```bash
npx tsx scripts/keeper.ts                                # local loop, authority key
KEEPER=keys/keeper.json ONCE=1 npx tsx scripts/keeper.ts # one pass as the keeper role
npx tsx scripts/restock.ts                               # one-off top-up before a demo
```

Hosted: [`.github/workflows/keeper.yml`](.github/workflows/keeper.yml) runs one keeper pass every 10 minutes
(`CABINET_ID=1`, `MIN_ACTIVE=8`). It needs the repo secret `KEEPER_KEYPAIR` (`gh secret set KEEPER_KEYPAIR <
keys/keeper.json`, done by the owner). If the secret is missing, the job fails on purpose.

### Script environment variables

| Variable | Default | Used by |
|---|---|---|
| `BASE_URL` | `https://api.devnet.solana.com` | `scripts/lib/common.ts` |
| `ER_URL` | `https://devnet-tee.magicblock.app` | `scripts/lib/common.ts` |
| `ER_VALIDATOR` | `MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo` | `scripts/lib/common.ts` |
| `CABINET_ID` | `1` | all scripts via `scripts/lib/common.ts` |
| `AUTHORITY` | `~/.config/solana/id.json` | setup, restock, keeper, crank, set_keeper, metaplex, rounds |
| `KEEPER`, `ONCE`, `MIN_ACTIVE` | unset, unset, 6 | `keeper.ts` (`MIN_ACTIVE` also `restock.ts`) |
| `SMALL_VAULT`, `PLAYER_NAMES` | unset | `setup_devnet.ts` |
| `ROUNDS`, `PLAYERS`, `REPORT_ONLY` | | `devnet_rounds.ts` (`ROUNDS`, `MYSTERY` also `e2e_public_drop.ts`) |
| `PLAYER` | | `e2e_magic_action.ts`, `e2e_crank.ts`, `e2e_public_drop.ts` |
| `TURNS` | | `ev_simulation.ts` |

Key paths are file paths, never key material.

## 3. Supabase (functions, database, cron)

```bash
npx supabase login                                   # or SUPABASE_ACCESS_TOKEN in the environment
npx supabase link --project-ref oionwghogsuqulkryewf
npx supabase db push                                 # supabase/migrations/*
npx supabase config push                             # anonymous sign-ins (supabase/config.toml)
# secrets: values come from .env, never typed into the shell history
set -a; . ./.env; set +a
npx supabase secrets set ELEVENLABS_API_KEY="$ELEVENLABS_API_KEY" FIRECRAWL_API_KEY="$FIRECRAWL_API_KEY" \
  POLLAR_SECRET_KEY="$POLLAR_SECRET_KEY" WATCH_BASE=https://clawrush-live.adoranto737.workers.dev
npx supabase secrets set TREASURY_SECRET="$(node -e 'const b=require("bs58");console.log((b.default??b).encode(Uint8Array.from(require("./keys/treasury.json"))))')"
npx supabase functions deploy agents voice prices rounds-sync pollar-topup --use-api
UPLOAD=1 npx tsx scripts/agent_pool.ts               # fund + register the agent wallet pool
```

`--use-api` deploys without Docker. All functions have `verify_jwt = false` (`supabase/config.toml`): each one checks
its own callers (agent bearer key, on-chain payment, or nothing to protect). `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` are injected by the platform. Cron jobs are created by
`supabase/migrations/20261128010000_prices_cron.sql` (`prices-refresh` every 30 min, `rounds-sync` every minute).

Function secrets (full list with comments in `.env.example`):

| Secret | Function | Required |
|---|---|---|
| `ELEVENLABS_API_KEY` (+ optional `ELEVENLABS_VOICE_ID`) | voice | yes |
| `FIRECRAWL_API_KEY` | prices | yes |
| `TREASURY_SECRET` | pollar-topup | yes |
| `POLLAR_SECRET_KEY` | pollar-topup | recommended (sender check) |
| `WATCH_BASE` | agents | yes (spectator links) |
| `ER_URL`, `SOLANA_RPC`, `POLLAR_SOLANA_RPC`, `USDC_MINT`, `PLAY_PASS_USDC`, `TOPUP_LAMPORTS` | various | optional, devnet defaults |

## 4. App (Cloudflare Workers static assets)

`app/next.config.ts` sets `output: "export"`, so `next build` writes a static site to `app/out`, served by the Worker
`clawrush-live` (`app/wrangler.jsonc`). Security headers and the Byte Arena iframe policy are in `app/public/_headers`.

```bash
cd app
npm ci
npm run lint
npm run build
npx wrangler deploy
```

Environment variables (baked in at build time, all public):

| Variable | Default | Read in |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | unset = live layer hidden | `app/src/lib/supabase.ts` |
| `NEXT_PUBLIC_POLLAR_KEY` | unset = Pollar panel hidden | `app/src/lib/pollar.ts` |
| `NEXT_PUBLIC_POLLAR_USDC_MINT`, `NEXT_PUBLIC_POLLAR_TREASURY` | devnet USDC / treasury | `app/src/lib/pollar.ts` |
| `NEXT_PUBLIC_BASE_URL` | `https://api.devnet.solana.com` | `app/src/lib/chain.ts` |
| `NEXT_PUBLIC_ER_URL` | `https://devnet-tee.magicblock.app` | `app/src/lib/chain.ts` |

The cabinet, mints and program ID come from `app/src/lib/devnet.json`, which `scripts/export_app_config.ts`
generates. The opt-in burner wallet and the session key are created in the visitor's browser and stay in `localStorage`.

## 5. Android / Seeker app

Build steps and signing are in [docs/sponsors/seeker.md](docs/sponsors/seeker.md). The APK only wraps the live site, so
web deploys update the phone app; rebuild only when name, icon or version change. Check Digital Asset Links:

```bash
curl -sI https://clawrush-live.adoranto737.workers.dev/.well-known/assetlinks.json | grep -i content-type   # application/json
adb install -r mobile/dist/clawrush-live.apk
```

## 6. Check a deploy

```bash
cd app && AIM=1 URL=https://clawrush-live.adoranto737.workers.dev KEY=../keys/webtest.json OUT=<scratch dir> node e2e/round.mjs
```

This plays a real round in headless Chrome at 390×844, idles through a turn to check that the app clears it, then
cashes out. It prints explorer links. `KEY` is a funded devnet test key from `keys/` (git-ignored).

Live smoke checks (no secrets needed):

```bash
F=https://oionwghogsuqulkryewf.supabase.co/functions/v1
curl -s $F/prices | jq '.rows[] | {mint, usd}'                      # Firecrawl prices
curl -s -X POST $F/rounds-sync | jq                               # indexer
curl -s $F/agents/state | jq .error                                # 401 message without a bearer key
curl -sI "https://clawrush-live.adoranto737.workers.dev/watch/?run=x" | grep -i content-security   # Byte iframe policy
```

Offline CI (`.github/workflows/ci.yml`): Rust math tests, the TS math port, Deno check + tests for the edge functions,
and app lint + build. No devnet, no secrets.
