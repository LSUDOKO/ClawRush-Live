-- Public reads of agent runs without exposing api_key_hash: column privileges instead of a security-definer view.
alter view public.agent_runs_public set (security_invoker = true);
create policy "runs readable" on public.agent_runs for select using (true);
revoke select on public.agent_runs from anon, authenticated;
grant select (id, callsign, source, wallet, status, phase, shots_total, shots_used, wins, score_usd,
  pending_shot, last_result, history, error, created_at, updated_at, finished_at)
  on public.agent_runs to anon, authenticated;
-- Realtime would ship whole rows; spectators follow run_events instead.
alter publication supabase_realtime drop table public.agent_runs;

drop extension if exists pg_net;
create extension pg_net schema extensions;
