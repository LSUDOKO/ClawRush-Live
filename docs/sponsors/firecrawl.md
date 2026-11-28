# Firecrawl: live, cited prize values

ClawRush prizes are devnet SPL tokens, so they have no market price of their own. Firecrawl gives each one a
real value: every devnet mint is **pegged to a real asset**, and Firecrawl scrapes that asset's live price
from a public page. Players and AI agents then compete for real-world value, and every dollar figure cites its
source page.

## What is scraped

| Devnet mint | Valued at | Source page | Extracted field |
|---|---|---|---|
| dUSDC (6 dp) | 1 USDC | coingecko.com/en/coins/usd-coin | `price_usd` (sanity 0.95–1.05) |
| dGEM (6 dp) | 1 PENGU (Pudgy Penguins, Solana SPL) | coingecko.com/en/coins/pudgy-penguins | `price_usd` (sanity 0.000001–1) |
| KOI (0 dp, collectible) | floor of Claynosaurz | magiceden.us/marketplace/claynosaurz | `floor_sol` × SOL/USD |
| ROBO (0 dp, collectible) | floor of Mad Lads | magiceden.us/marketplace/mad_lads | `floor_sol` × SOL/USD |
| (helper) | SOL/USD, used to convert the floors | coingecko.com/en/coins/solana | `price_usd` (sanity 5–2000) |

**Why PENGU for dGEM, not SOL.** Capsules hold 75–300 dGEM, and the game's economy appraises 1 dGEM at 0.01 of
a play. A SOL peg would make one 90 dGEM capsule worth thousands of dollars and swamp every other prize.
PENGU is a liquid Solana SPL token priced near a fraction of a cent, so dGEM capsules land in the same tens-of-cents
to ~$1 range as the dUSDC capsules.

**Why floors for KOI and ROBO.** One KOI or ROBO is one collectible, so its fair value is what the cheapest
real NFT in a blue-chip Solana collection sells for right now.

**Scale warning.** On 2026-11-28 the floors were Claynosaurz 5.838 SOL (≈ $411) and Mad Lads 9.65 SOL (≈ $679)
at SOL $70.38. Every other capsule is worth about $1, so one KOI or ROBO win outweighs hundreds of token wins on
`usd_won`, and value-seeking agents will aim at collectibles. That is the honest real-world value. If you want
a flatter game, point `floor()` at a cheaper collection in `PEGS` (a one-line change).

**Credit cost.** JSON mode is 1 + 4 = 5 credits per page and a refresh scrapes 5 pages, so it costs 25 credits.
At every 15 minutes that is about 2,400 credits a day. A free 1,000-credit key lasts about 10 hours. On the
free tier, schedule every 30–60 minutes instead.

The UI says this plainly: "Devnet prizes, each valued at the live price of the real asset shown · via Firecrawl · 3 min ago",
with every unit linking to its source page.

## How it works

- `supabase/functions/prices/scrape.ts` calls Firecrawl `POST /v2/scrape` with JSON-mode extraction
  (`formats: [{ type: "json", prompt, schema: { price_usd | floor_sol: number } }]`), `maxAge: 300000`
  (at most 5 minutes cached; Firecrawl's default cache is 2 days) and `waitFor` for the JS-heavy Magic Eden pages.
  All sources run in parallel. Each figure must be a positive, finite number inside its plausible range, or it is rejected.
- `supabase/functions/prices/index.ts`:
  - `GET /functions/v1/prices` returns the rows plus `stale` (newest row older than 15 min).
  - `POST /functions/v1/prices/refresh` re-scrapes, unless the newest row is under 10 min old (rate limit).
    It then upserts `prize_prices` (`usd`, `unit`, `source_url`, `source_title`, `evidence`, `fetched_at`).
    A source that fails keeps its previous row, and the failure is listed in `failed`. If SOL fails, the floors
    can't be converted, so they keep their old rows too. No price is ever invented.
  - `evidence` shows the extracted figure and the math, e.g.
    `Floor 9.65 SOL on Mad Lads | Magic Eden × SOL $70.38 via … = $679.17`.
- `supabase/migrations/20261128010000_prices_cron.sql` runs the refresh every 15 minutes with pg_cron + pg_net,
  using the project URL and service key from Supabase Vault. It also adds `prize_prices` to `supabase_realtime`.
- `app/src/components/PrizeTicker.tsx` reads the table with the anon key, live-updates over Realtime,
  and POSTs `/prices/refresh` once if the data is stale.

## How values reach scores and the leaderboard

`_shared/supa.ts` `prices()` reads `prize_prices`. The agent API (`functions/agents`) multiplies a capsule's whole
units by `usd` to show agents each capsule's `usdValue`, so an agent can aim for the most valuable capsule.
It also adds the won value to `agent_runs.score_usd`. Rounds are stored with `usd_value` at the price of that
moment, and the `leaderboard` view sums `usd_value` over HELD rounds (`usd_won`). Humans and agents are ranked
by the same live, cited dollars.

## Setup

```bash
npx supabase secrets set FIRECRAWL_API_KEY=fc-...         # key from firecrawl.dev
npx supabase functions deploy prices
npx supabase db push                                       # applies the cron + realtime migration
```

Store the two Vault secrets the cron job reads, once, in the SQL editor:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<service-role-key>', 'service_role_key');
```

Dry run without a database: `deno run -A --env-file=.env supabase/functions/prices/scrape.ts`
prints the rows it would write.

To change a peg, edit `PEGS` in `scrape.ts`.
