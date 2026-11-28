-- Scheduled jobs (pg_cron + pg_net). Both functions are public (verify_jwt = false) and re-read
-- their sources themselves, so the cron needs no secret: only the project URL.
-- Pattern: https://supabase.com/docs/guides/functions/schedule-functions
--   prices-refresh: Firecrawl prize prices every 30 min (25 Firecrawl credits a pass; fits the free tier).
--   rounds-sync:    index the latest on-chain round every minute, even when no browser tab is open.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname in ('prices-refresh', 'rounds-sync');

select cron.schedule('prices-refresh', '*/30 * * * *', $$
  select net.http_post(
    url := 'https://oionwghogsuqulkryewf.supabase.co/functions/v1/prices/refresh',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 60000);
$$);

select cron.schedule('rounds-sync', '* * * * *', $$
  select net.http_post(
    url := 'https://oionwghogsuqulkryewf.supabase.co/functions/v1/rounds-sync',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000);
$$);

-- The PrizeTicker subscribes to row changes.
alter publication supabase_realtime add table public.prize_prices;
