// rounds-sync: indexes resolved on-chain rounds into public.rounds for the leaderboard.
// It never trusts the caller: any client may ping it, and it re-reads the cabinet from the rollup itself.
// Called by every open game tab when it sees a new round, and by pg_cron every minute.
import { cors, db, json, prices } from "../_shared/supa.ts";
import { readCabinet } from "../_shared/game.ts";
import { roundRow } from "./row.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const cab = await readCabinet();
    const l = cab.last;
    if (!l.round || l.outcome === 0) return json({ indexed: null, reason: "no resolved round yet" });
    const { data: have } = await db.from("rounds").select("round").eq("round", l.round).maybeSingle();
    if (have) return json({ indexed: l.round, fresh: false });

    // Agent wallets are known server-side; tag their rounds with the agent's callsign.
    const { data: w } = await db.from("agent_wallets").select("pubkey, leased_run").eq("pubkey", l.player).maybeSingle();
    let callsign: string | null = null;
    if (w?.leased_run) {
      const { data: r } = await db.from("agent_runs").select("callsign").eq("id", w.leased_run).maybeSingle();
      callsign = r?.callsign ?? null;
    }
    const row = roundRow(l, await prices(), !!w, callsign);
    const { error } = await db.from("rounds").upsert(row, { onConflict: "round", ignoreDuplicates: true });
    if (error) return json({ error: error.message }, 500);
    return json({ indexed: l.round, fresh: true, row });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
