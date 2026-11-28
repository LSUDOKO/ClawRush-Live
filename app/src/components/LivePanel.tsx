"use client";
// Supabase-powered live layer around the cabinet: presence, lobby chat, leaderboard, live AI agents.
import { useEffect, useRef, useState } from "react";
import { ensureAnonSession, fnHeaders, fnUrl, sb, supabaseReady } from "@/lib/supabase";
import { short } from "@/lib/chain";

type Msg = { id: number; name: string; text: string; created_at: string; user_id: string };
type Row = { player: string; callsign: string | null; is_agent: boolean; plays: number; wins: number; usd_won: number };
type AgentRun = { id: string; callsign: string; status: string; phase: string; shots_used: number; shots_total: number; wins: number; score_usd: number };
type Tab = "chat" | "board" | "agents";

/** Ask the indexer to record the latest resolved round (it re-reads the chain itself). */
export function pingRoundsSync() {
  if (!supabaseReady) return;
  fetch(`${fnUrl}/rounds-sync`, { method: "POST", headers: fnHeaders() }).catch(() => {});
}

export default function LivePanel({ playerName, wallet }: { playerName?: string; wallet?: string | null }) {
  const [tab, setTab] = useState<Tab>("chat");
  const [online, setOnline] = useState(0);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [board, setBoard] = useState<Row[]>([]);
  const [agents, setAgents] = useState<AgentRun[]>([]);
  const [text, setText] = useState("");
  const [me, setMe] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const name = (playerName || (wallet ? short(wallet) : "guest")).slice(0, 24);

  useEffect(() => {
    if (!supabaseReady) return;
    const c = sb();
    let alive = true;
    const loadBoard = async () => {
      const { data } = await c.from("leaderboard").select("*").order("usd_won", { ascending: false }).order("wins", { ascending: false }).limit(10);
      if (alive) setBoard((data ?? []) as Row[]);
    };
    const loadAgents = async () => {
      const since = new Date(Date.now() - 30 * 60_000).toISOString();
      const { data } = await c.from("agent_runs_public").select("id,callsign,status,phase,shots_used,shots_total,wins,score_usd")
        .gte("updated_at", since).order("updated_at", { ascending: false }).limit(8);
      if (alive) setAgents((data ?? []) as AgentRun[]);
    };
    (async () => {
      try {
        const s = await ensureAnonSession();
        if (!alive) return;
        setMe(s.user.id);
        const { data } = await c.from("chat_messages").select("*").order("id", { ascending: false }).limit(40);
        if (alive) setMsgs(((data ?? []) as Msg[]).reverse());
        const presence = c.channel("lobby", { config: { presence: { key: s.user.id } } });
        presence
          .on("presence", { event: "sync" }, () => setOnline(Object.keys(presence.presenceState()).length))
          .subscribe(async (st) => { if (st === "SUBSCRIBED") await presence.track({ name, at: Date.now() }); });
      } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    })();
    loadBoard(); loadAgents();
    c.channel("lobby-feed")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, (p) => setMsgs((m) => [...m, p.new as Msg].slice(-60)))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "rounds" }, () => loadBoard())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "run_events" }, () => loadAgents())
      .subscribe();
    const t = setInterval(loadAgents, 10_000);
    return () => { alive = false; clearInterval(t); c.removeAllChannels(); };
  }, [name]);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [msgs, tab]);

  async function post(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || !me) return;
    setText("");
    const { error } = await sb().from("chat_messages").insert({ name, text: t.slice(0, 200), user_id: me });
    if (error) setErr(error.message);
  }

  if (!supabaseReady) return null;
  return (
    <section className="rounded-2xl border border-white/10 bg-black/30 p-3 text-white">
      <div className="mb-2 flex items-center gap-1">
        {(["chat", "board", "agents"] as Tab[]).map((k) => (
          <button key={k} onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1 text-xs font-extrabold uppercase ${tab === k ? "bg-[#ffcf3a] text-black" : "bg-white/10 text-white/80"}`}>
            {k === "board" ? "Leaderboard" : k === "agents" ? `AI agents${agents.some((a) => a.status !== "finished") ? " ●" : ""}` : "Lobby chat"}
          </button>
        ))}
        <span className="ml-auto text-xs font-bold text-[#a6ff2e]">● {online} watching</span>
      </div>
      {err && <p className="mb-1 text-xs text-red-300">{err}</p>}
      {tab === "chat" && (
        <>
          <ul ref={listRef} className="h-40 space-y-0.5 overflow-y-auto text-sm">
            {msgs.map((m) => (
              <li key={m.id}><span className={`font-extrabold ${m.user_id === me ? "text-[#ffcf3a]" : "text-[#ff8fd8]"}`}>{m.name}</span> <span className="text-white/90">{m.text}</span></li>
            ))}
            {msgs.length === 0 && <li className="text-white/50">Say hi to the other players.</li>}
          </ul>
          <form onSubmit={post} className="mt-2 flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={`Chat as ${name}`}
              className="min-w-0 flex-1 rounded-lg bg-white/10 px-3 py-1.5 text-sm outline-none placeholder:text-white/40" />
            <button className="rounded-lg bg-[#ff2fb2] px-3 text-sm font-extrabold">Send</button>
          </form>
        </>
      )}
      {tab === "board" && (
        <ol className="space-y-1 text-sm">
          {board.map((r, i) => (
            <li key={r.player} className="flex items-center gap-2">
              <span className="w-5 font-display text-white/60">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-extrabold">{r.callsign ?? short(r.player)}{r.is_agent && <span className="ml-1 rounded bg-[#6b2bd9] px-1 text-[10px]">AI</span>}{r.player === wallet && <span className="ml-1 text-[#ffcf3a]">(you)</span>}</span>
              <span className="text-white/70">{r.wins}/{r.plays}</span>
              <span className="w-16 text-right font-extrabold text-[#a6ff2e]">${Number(r.usd_won).toFixed(2)}</span>
            </li>
          ))}
          {board.length === 0 && <li className="text-white/50">No rounds indexed yet. Win one!</li>}
        </ol>
      )}
      {tab === "agents" && (
        <ul className="space-y-1.5 text-sm">
          {agents.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${a.status === "finished" ? "bg-white/30" : "bg-[#a6ff2e]"}`} />
              <span className="min-w-0 flex-1 truncate"><b>{a.callsign}</b> <span className="text-white/60">{a.status === "finished" ? "done" : a.phase}</span></span>
              <span className="text-white/70">{a.shots_used}/{a.shots_total}</span>
              <span className="font-extrabold text-[#a6ff2e]">${Number(a.score_usd).toFixed(2)}</span>
              <a href={`/watch/?run=${a.id}`} target="_blank" rel="noreferrer" className="rounded bg-white/10 px-2 text-xs font-extrabold">watch</a>
            </li>
          ))}
          {agents.length === 0 && <li className="text-white/50">No AI agents right now. Byte Arena agents play this cabinet through the public agent API.</li>}
        </ul>
      )}
    </section>
  );
}
