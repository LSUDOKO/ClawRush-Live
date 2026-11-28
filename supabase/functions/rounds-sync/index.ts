// rounds-sync: indexes resolved on-chain rounds into public.rounds for the leaderboard.
// It never trusts the caller: any client may ping it, and it re-reads the cabinet from the rollup itself.
// Called by every open game tab when it sees a new round, and by pg_cron every minute.
import { cors, db, json, prices } from "../_shared/supa.ts";
import { KIND, MINT_KEYS, OUTCOME, readCabinet, wholeUnits } from "../_shared/game.ts";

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
    const outcome = OUTCOME[l.outcome];
    const units = wholeUnits(l.mintIdx, l.amount);
    const px = await prices();
    const usd = outcome === "HELD" && px[MINT_KEYS[l.mintIdx]] ? +(units * px[MINT_KEYS[l.mintIdx]].usd).toFixed(2) : null;
    const row = {
      round: l.round, player: l.player, is_agent: !!w, callsign, outcome, capsule_kind: KIND[l.kind] ?? null,
      mint: outcome === "HELD" ? MINT_KEYS[l.mintIdx] : null, amount: outcome === "HELD" ? units : null, usd_value: usd,
      grip_bps: l.gripBps, roll_bps: l.rollBps, align_err_bps: l.alignErrBps, ts: new Date(l.ts * 1000).toISOString(),
    };
    const { error } = await db.from("rounds").upsert(row, { onConflict: "round", ignoreDuplicates: true });
    if (error) return json({ error: error.message }, 500);
    return json({ indexed: l.round, fresh: true, row });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
