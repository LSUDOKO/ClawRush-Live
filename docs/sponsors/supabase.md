# Supabase in ClawRush Live

Supabase is the whole off-chain backend: the agent API, the voice/pricing/top-up services, the realtime lobby and the leaderboard. The game itself stays on Solana; Supabase indexes it, serves it to agents and makes it social.

Project: `clawrush-live` (`oionwghogsuqulkryewf`, us-east-1).

| Supabase feature | Used for |
|---|---|
| **Edge Functions** (5) | `agents` (Byte Arena agent API, signs real devnet transactions from a leased wallet pool), `voice` (ElevenLabs), `prices` (Firecrawl), `rounds-sync` (chain indexer), `pollar-topup` (on-chain payment verification + gas top-up) |
| **Postgres + RLS** | `agent_wallets` (service-role only), `agent_runs` (public read via column grants that hide the API key hash), `run_events`, `rounds`, `leaderboard` view, `prize_prices`, `chat_messages`, `pollar_topups` |
| **Realtime** | `postgres_changes` streams agent run events to the `/watch` spectator page, new chat lines and rounds to the lobby, and price updates to the ticker. **Presence** powers the "N watching" counter. |
| **Anonymous Auth** | Every visitor gets a real `auth.uid()` with no sign-up; chat RLS only lets a user post as themselves. |
| **Storage** | Public `voice` bucket caches generated ElevenLabs announcer lines and SFX by content hash, so each line is paid for once. |
| **pg_cron + pg_net** | `prices-refresh` every 30 min (Firecrawl), `rounds-sync` every minute (indexes rounds even with no browser open). |
| **Background tasks** | `EdgeRuntime.waitUntil` runs the 20-40 s on-chain shot after the agent's HTTP call returns, so Byte's 12 s per-call limit is never hit. |

Security: Supabase advisors run after every migration. The view that exposed `agent_runs` as security-definer was replaced by column privileges; `pg_net` lives in `extensions`.

## Deploy

```bash
npx supabase link --project-ref oionwghogsuqulkryewf
npx supabase db push                       # migrations in supabase/migrations
npx supabase config push                   # anonymous sign-ins
npx supabase secrets set ELEVENLABS_API_KEY=... FIRECRAWL_API_KEY=... TREASURY_SECRET=... WATCH_BASE=...
npx supabase functions deploy agents voice prices rounds-sync pollar-topup --use-api
UPLOAD=1 npx tsx scripts/agent_pool.ts     # register the pre-funded agent wallets
```
