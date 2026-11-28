-- Refresh Firecrawl prize prices every 15 minutes (pg_cron + pg_net), and stream price changes to browsers.
-- Pattern: https://supabase.com/docs/guides/functions/schedule-functions
--
-- Before this job can authenticate, store two secrets in Supabase Vault once (SQL editor, not in git):
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<service-role-key>', 'service_role_key');
-- To rotate: select vault.update_secret((select id from vault.secrets where name = 'service_role_key'), '<new key>');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Idempotent: drop an older copy of the job before scheduling.
select cron.unschedule(jobid) from cron.job where jobname = 'prices-refresh';

select cron.schedule(
  'prices-refresh',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/prices/refresh',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) as request_id;
  $$
);

-- The PrizeTicker subscribes to row changes.
alter publication supabase_realtime add table public.prize_prices;
