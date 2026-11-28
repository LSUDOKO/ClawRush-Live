-- ClawRush Live: everything off-chain that the sponsor integrations need.
-- On-chain state (cabinet, capsules, prizes) stays on Solana; these tables index it, never replace it.

create extension if not exists pgcrypto;

-- ───────────── Agent wallet pool (Byte Arena / any HTTP agent) ─────────────
-- Pre-funded devnet wallets the server signs with on behalf of an agent run.
-- Secret keys are readable only by the service role (RLS on, no policies).
create table if not exists public.agent_wallets (
  pubkey        text primary key,
  secret        text not null,              -- base58 secret key, devnet only
  leased_until  timestamptz,
  leased_run    uuid,
  created_at    timestamptz not null default now()
);
alter table public.agent_wallets enable row level security;

-- ───────────── Agent runs ─────────────
create table if not exists public.agent_runs (
  id            uuid primary key default gen_random_uuid(),
  api_key_hash  text not null,              -- sha256 of the bearer key handed to the agent
  callsign      text not null,
  source        text not null default 'byte',
  wallet        text references public.agent_wallets(pubkey),
  status        text not null default 'ready',   -- ready | aiming | resolved | finished | error
  phase         text not null default 'ready',   -- human-readable sub-step for spectators
  shots_total   int  not null default 3,
  shots_used    int  not null default 0,
  wins          int  not null default 0,
  score_usd     numeric not null default 0,
  pending_shot  jsonb,                      -- {x,z,targetId,at}
  last_result   jsonb,                      -- last resolved shot
  history       jsonb not null default '[]'::jsonb,
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz
);
alter table public.agent_runs enable row level security;
-- Spectators (the watch page, the leaderboard) may read runs, but never the key hash.
create or replace view public.agent_runs_public with (security_invoker = false) as
  select id, callsign, source, wallet, status, phase, shots_total, shots_used, wins, score_usd,
         pending_shot, last_result, history, error, created_at, updated_at, finished_at
  from public.agent_runs;
grant select on public.agent_runs_public to anon, authenticated;

-- Event feed per run: what the agent did, with transaction signatures. Streams to the watch page over Realtime.
create table if not exists public.run_events (
  id         bigserial primary key,
  run_id     uuid not null references public.agent_runs(id) on delete cascade,
  kind       text not null,                 -- deploy | queue | aim | drop | result | finish | error | voice
  text       text not null,
  sig        text,
  layer      text,                          -- devnet | er
  created_at timestamptz not null default now()
);
alter table public.run_events enable row level security;
create policy "events readable" on public.run_events for select using (true);
create index if not exists run_events_run on public.run_events(run_id, id);

-- ───────────── Rounds index (humans and agents) ─────────────
-- One row per on-chain round, written only by the rounds-sync edge function after it re-reads the cabinet itself.
create table if not exists public.rounds (
  round        bigint primary key,
  player       text not null,
  is_agent     boolean not null default false,
  callsign     text,
  outcome      text not null,               -- HELD | SLIP | MISS
  capsule_kind text,
  mint         text,
  amount       numeric,                     -- whole units
  usd_value    numeric,                     -- priced by Firecrawl snapshot at the time
  grip_bps     int,
  roll_bps     int,
  align_err_bps int,
  ts           timestamptz not null
);
alter table public.rounds enable row level security;
create policy "rounds readable" on public.rounds for select using (true);

create or replace view public.leaderboard with (security_invoker = true) as
  select player, max(callsign) as callsign, bool_or(is_agent) as is_agent,
         count(*) as plays, count(*) filter (where outcome = 'HELD') as wins,
         coalesce(sum(usd_value) filter (where outcome = 'HELD'), 0) as usd_won,
         max(ts) as last_play
  from public.rounds group by player;
grant select on public.leaderboard to anon, authenticated;

-- ───────────── Firecrawl prize pricing ─────────────
create table if not exists public.prize_prices (
  mint         text primary key,             -- dUSDC | dGEM | KOI | ROBO
  usd          numeric not null,
  unit         text not null,                -- what one whole unit is pegged to
  source_url   text not null,
  source_title text,
  evidence     text,                         -- the exact figure/line Firecrawl extracted
  fetched_at   timestamptz not null default now()
);
alter table public.prize_prices enable row level security;
create policy "prices readable" on public.prize_prices for select using (true);

-- ───────────── Lobby chat (Realtime) ─────────────
create table if not exists public.chat_messages (
  id         bigserial primary key,
  user_id    uuid not null default auth.uid(),
  name       text not null check (char_length(name) between 1 and 24),
  text       text not null check (char_length(text) between 1 and 200),
  created_at timestamptz not null default now()
);
alter table public.chat_messages enable row level security;
create policy "chat readable" on public.chat_messages for select using (true);
-- Anonymous sign-in gives every visitor a real auth.uid(); they may only post as themselves.
create policy "chat insert own" on public.chat_messages for insert to authenticated with check (user_id = auth.uid());

-- ───────────── Pollar payments → play top-ups ─────────────
create table if not exists public.pollar_topups (
  payment_sig   text primary key,            -- the Pollar Solana payment; one top-up per payment
  pollar_wallet text not null,
  play_wallet   text not null,
  usdc_amount   numeric not null,
  status        text not null default 'pending', -- pending | done | rejected
  topup_sigs    jsonb not null default '[]'::jsonb,
  reason        text,
  created_at    timestamptz not null default now()
);
alter table public.pollar_topups enable row level security;
create policy "topups readable" on public.pollar_topups for select using (true);

-- ───────────── Realtime ─────────────
alter publication supabase_realtime add table public.run_events;
alter publication supabase_realtime add table public.chat_messages;
alter publication supabase_realtime add table public.rounds;
alter publication supabase_realtime add table public.agent_runs;

-- ───────────── Storage: generated ElevenLabs audio (SFX, music, announcer lines) ─────────────
insert into storage.buckets (id, name, public) values ('voice', 'voice', true) on conflict (id) do nothing;
