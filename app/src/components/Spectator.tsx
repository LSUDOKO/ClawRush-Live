"use client";
// Read-only spectator screen for one agent run (Byte Arena embeds this as its watchUrl).
// No wallet, no controls, no audio dependency; polls unconditionally (iframes in a broadcast tab are never focused).
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { decodeCabinet, erPublic, cabinetPda, fmtAmount, explorerTx, short, type Cabinet } from "@/lib/chain";
import { sb, supabaseReady } from "@/lib/supabase";
import type { Anim } from "./CabinetCanvas";
const Cabinet3D = dynamic(() => import("./Cabinet3D"), { ssr: false, loading: () => null });

type RunRow = {
  id: string; callsign: string; status: string; phase: string; shots_total: number; shots_used: number; wins: number;
  score_usd: number; wallet: string | null; last_result: Record<string, unknown> | null; finished_at: string | null;
};
type Ev = { id: number; kind: string; text: string; sig: string | null; layer: string | null; created_at: string };

export default function Spectator({ runId }: { runId: string }) {
  const [cab, setCab] = useState<Cabinet | null>(null);
  const [run, setRun] = useState<RunRow | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [anim, setAnim] = useState<Anim>({ phase: "idle", t0: 0 });
  const [err, setErr] = useState<string | null>(null);
  const lastRound = useRef(-1);

  // Cabinet: straight from the rollup, ~3 reads a second.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const a = await erPublic.getAccountInfo(cabinetPda);
        if (!alive || !a) return;
        const c = decodeCabinet(a.data);
        setCab(c);
        if (c.pendingVrf) setAnim((p) => (p.phase === "drop" ? p : { phase: "drop", t0: performance.now() }));
        if (lastRound.current >= 0 && c.last.round !== lastRound.current)
          setAnim({ phase: c.last.outcome === 1 ? "hold" : "lift", t0: performance.now(), outcome: c.last.outcome, capsuleIdx: c.last.capsuleId });
        lastRound.current = c.last.round;
      } catch (e) { if (alive) setErr(e instanceof Error ? e.message : String(e)); }
    };
    tick();
    const t = setInterval(tick, 350);
    return () => { alive = false; clearInterval(t); };
  }, []);

  // Run + events: Supabase (polling the public view, Realtime for the event feed).
  useEffect(() => {
    if (!supabaseReady || !runId) return;
    const c = sb();
    let alive = true;
    const loadRun = async () => {
      const { data } = await c.from("agent_runs_public").select("*").eq("id", runId).maybeSingle();
      if (alive) setRun(data as RunRow | null);
    };
    (async () => {
      await loadRun();
      const { data } = await c.from("run_events").select("*").eq("run_id", runId).order("id", { ascending: false }).limit(30);
      if (alive) setEvents((data ?? []) as Ev[]);
    })();
    const ch = c.channel(`run:${runId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "run_events", filter: `run_id=eq.${runId}` },
        (p) => { setEvents((e) => [p.new as Ev, ...e].slice(0, 30)); loadRun(); })
      .subscribe();
    const t = setInterval(loadRun, 2000);
    return () => { alive = false; clearInterval(t); c.removeChannel(ch); };
  }, [runId]);

  const mine = run?.wallet && cab?.turnOwner === run.wallet;
  const claw = cab ? { x: cab.clawX, z: cab.clawZ } : { x: 120, z: 120 };
  return (
    <main className="flex h-dvh w-full flex-col bg-[#12041f] text-white">
      <header className="flex items-center justify-between gap-3 px-4 py-2">
        <div className="min-w-0">
          <p className="font-display text-xl leading-none text-[#ffcf3a]">ClawRush Live</p>
          <p className="truncate text-xs font-bold text-white/60">AI agent run · real Solana devnet transactions</p>
        </div>
        {run && (
          <div className="flex items-center gap-2 text-right">
            <div>
              <p className="font-display text-lg leading-none">{run.callsign}</p>
              <p className="text-xs font-bold text-white/70">{run.wallet ? short(run.wallet) : ""}</p>
            </div>
            <Stat label="shots" value={`${run.shots_used}/${run.shots_total}`} />
            <Stat label="wins" value={String(run.wins)} />
            <Stat label="won" value={`$${Number(run.score_usd).toFixed(2)}`} accent />
          </div>
        )}
      </header>
      <section className="relative min-h-0 flex-1">
        {cab ? <Cabinet3D cabinet={cab} claw={claw} view="front" anim={anim} reduced={false} />
          : <p className="p-6 text-center text-sm font-bold text-white/70">{err ?? "Connecting to the live cabinet…"}</p>}
        <div className="pointer-events-none absolute left-3 top-3 rounded-xl bg-black/55 px-3 py-2 text-sm font-extrabold">
          {!supabaseReady ? "Run feed not configured" : !run ? "Waiting for the run…" : run.status === "finished" ? "Run over" : run.phase}
          {mine && <span className="ml-2 rounded bg-[#a6ff2e] px-1.5 text-black">CLAW IN HAND</span>}
          {cab && !mine && cab.queue.length > 0 && <span className="ml-2 text-white/70">{cab.queue.length} queued</span>}
        </div>
      </section>
      <footer className="max-h-[34%] overflow-y-auto border-t border-white/10 px-4 py-2">
        <ul className="space-y-1 text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex gap-2">
              <span className={`w-14 shrink-0 font-extrabold uppercase ${e.kind === "result" ? "text-[#a6ff2e]" : e.kind === "error" ? "text-red-400" : "text-white/50"}`}>{e.kind}</span>
              <span className="min-w-0 flex-1">{e.text}</span>
              {e.sig && <a className="shrink-0 text-[#ff2fb2] underline" href={explorerTx(e.sig, e.layer === "er")} target="_blank" rel="noreferrer">tx</a>}
            </li>
          ))}
          {cab && cab.last.round > 0 && events.length === 0 && (
            <li className="text-white/60">Last round #{cab.last.round}: {["", "held", "slipped", "missed"][cab.last.outcome]} {cab.last.outcome === 1 ? fmtAmount(cab.last.mintIdx, cab.last.amount) : ""}</li>
          )}
        </ul>
      </footer>
    </main>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-lg bg-white/10 px-2 py-1 text-center">
      <p className={`font-display text-base leading-none ${accent ? "text-[#a6ff2e]" : ""}`}>{value}</p>
      <p className="text-[10px] font-bold uppercase text-white/60">{label}</p>
    </div>
  );
}
