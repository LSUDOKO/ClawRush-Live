"use client";
// Live prize values scraped by Firecrawl (supabase/functions/prices). Each devnet mint is valued at the live
// price of a real asset; this ticker says which, cites the source page, and asks for a refresh when stale.
import { useEffect, useRef, useState } from "react";
import { sb, supabaseReady, fnUrl, fnHeaders } from "@/lib/supabase";

export type PrizeRow = {
  mint: string; usd: number; unit: string; source_url: string; source_title: string | null; evidence: string | null; fetched_at: string;
};
const STALE_MS = 15 * 60_000;
const ORDER = ["dUSDC", "dGEM", "KOI", "ROBO"];

/** USD value of `wholeUnits` of `mint` (e.g. 90 dGEM, 1 KOI), or null if that mint has no price yet. */
export function usdFor(mint: string, wholeUnits: number, rows: PrizeRow[]): number | null {
  const r = rows.find((x) => x.mint === mint);
  const usd = r ? Number(r.usd) : NaN;
  return Number.isFinite(usd) && Number.isFinite(wholeUnits) ? usd * wholeUnits : null;
}

/** "$0.42", "$1,234", "$0.0043" */
export function fmtUsd(v: number): string {
  if (v >= 100) return `$${Math.round(v).toLocaleString("en-US")}`;
  if (v >= 0.1) return `$${v.toFixed(2)}`;
  return `$${v.toPrecision(2)}`;
}

function ago(iso: string, now: number) {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}
const norm = (r: PrizeRow): PrizeRow => ({ ...r, usd: Number(r.usd) }); // numeric arrives as a string

/** Load prize_prices and keep it live over Realtime. Empty when Supabase isn't configured. */
export function usePrizePrices(): PrizeRow[] {
  const [rows, setRows] = useState<PrizeRow[]>([]);
  const asked = useRef(false);
  useEffect(() => {
    if (!supabaseReady) return;
    const c = sb();
    let alive = true;
    const refreshIfStale = (list: PrizeRow[]) => {
      const newest = Math.max(0, ...list.map((r) => Date.parse(r.fetched_at)));
      if (asked.current || Date.now() - newest < STALE_MS) return;
      asked.current = true; // once per mount, so a failing refresh can't loop
      fetch(`${fnUrl}/prices/refresh`, { method: "POST", headers: fnHeaders() }).catch(() => {});
    };
    c.from("prize_prices").select("*").then(({ data }) => {
      if (!alive || !data) return;
      const list = (data as PrizeRow[]).map(norm);
      setRows(list);
      refreshIfStale(list);
    });
    const ch = c.channel(`prize_prices:${Math.random().toString(36).slice(2)}`) // unique per hook user
      .on("postgres_changes", { event: "*", schema: "public", table: "prize_prices" }, (p) => {
        const row = p.new as PrizeRow;
        if (!row?.mint) return;
        setRows((prev) => [...prev.filter((r) => r.mint !== row.mint), norm(row)]);
      })
      .subscribe();
    return () => { alive = false; c.removeChannel(ch); };
  }, []);
  return rows;
}

export default function PrizeTicker({ className = "" }: { className?: string }) {
  const rows = usePrizePrices();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!supabaseReady || rows.length === 0) return null;

  const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.mint) - ORDER.indexOf(b.mint));
  const newest = sorted.reduce((m, r) => (r.fetched_at > m ? r.fetched_at : m), sorted[0].fetched_at);
  return (
    <section className={`panel px-3 py-2 text-xs ${className}`} aria-label="Live prize values">
      <ul className="flex gap-3 overflow-x-auto whitespace-nowrap">
        {sorted.map((r) => (
          <li key={r.mint} title={r.evidence ?? undefined}>
            <span className="font-bold text-[var(--gold)]">{r.mint}</span>{" "}
            <span className="font-display">{fmtUsd(r.usd)}</span>{" "}
            <a href={r.source_url} target="_blank" rel="noreferrer" className="text-white/60 underline decoration-dotted">
              {r.unit}
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[10px] text-white/60">
        Devnet prizes, each valued at the live price of the real asset shown · via Firecrawl · {ago(newest, now)}
        {now - Date.parse(newest) > STALE_MS ? " (refreshing)" : ""}
      </p>
    </section>
  );
}
