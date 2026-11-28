// Firecrawl price scraping for the prize mints. Pure: no DB, no Supabase import, so it can be dry-run with
// `deno run -A --env-file=.env supabase/functions/prices/scrape.ts`.
// API: POST https://api.firecrawl.dev/v2/scrape, formats:[{type:"json", prompt, schema}] -> data.json, data.metadata.

export type PriceRow = {
  mint: string; usd: number; unit: string; source_url: string; source_title: string | null; evidence: string; fetched_at: string;
};
type Source = { url: string; field: "price_usd" | "floor_sol"; prompt: string; min: number; max: number; waitFor?: number };
type Peg = { mint: string; unit: string; sources: Source[] }; // sources tried in order, first sane value wins

const coin = (slug: string, sym: string, min: number, max: number): Source => ({
  url: `https://www.coingecko.com/en/coins/${slug}`, field: "price_usd", min, max,
  prompt: `The current price of 1 ${sym} in US dollars, as shown at the top of the page. A plain number, no $ sign.`,
});
const floor = (slug: string, name: string): Source[] => [
  { url: `https://magiceden.us/marketplace/${slug}`, field: "floor_sol", min: 0.001, max: 10000, waitFor: 4000,
    prompt: `The current floor price of the ${name} NFT collection, in SOL (not USD, not lamports). A plain number.` },
];

// Each devnet mint is valued at the live price of a real asset. Change pegs here.
export const PEGS: Peg[] = [
  { mint: "dUSDC", unit: "1 USDC", sources: [coin("usd-coin", "USDC", 0.95, 1.05)] },
  // PENGU: liquid Solana SPL token priced near the game's 0.01-play dGEM appraisal (SOL would make a 90 dGEM capsule worth thousands).
  { mint: "dGEM", unit: "1 PENGU (Pudgy Penguins, Solana SPL)", sources: [coin("pudgy-penguins", "PENGU", 0.000001, 1)] },
  { mint: "KOI", unit: "1 Claynosaurz NFT (floor)", sources: floor("claynosaurz", "Claynosaurz") },
  { mint: "ROBO", unit: "1 Mad Lads NFT (floor)", sources: floor("mad_lads", "Mad Lads") },
];
export const SOL_SOURCE = coin("solana", "SOL", 5, 2000);

/** Positive, finite and inside the plausible range, or null. Never guess. */
export function sane(v: unknown, min: number, max: number): number | null {
  const n = typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : Number(v);
  return Number.isFinite(n) && n > 0 && n >= min && n <= max ? n : null;
}

type Hit = { value: number; url: string; title: string | null };
async function scrapeOne(s: Source, key: string): Promise<Hit> {
  const r = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(55_000),
    body: JSON.stringify({
      url: s.url,
      maxAge: 300_000, // at most 5 min old (Firecrawl's default cache is 2 days)
      timeout: 50_000,
      ...(s.waitFor ? { waitFor: s.waitFor } : {}),
      onlyMainContent: false,
      formats: [{ type: "json", prompt: s.prompt, schema: { type: "object", properties: { [s.field]: { type: "number" } }, required: [s.field] } }],
    }),
  });
  const body = await r.json().catch(() => null);
  if (!r.ok || !body?.success) throw new Error(`Firecrawl ${r.status} for ${s.url}: ${body?.error ?? "no body"}`);
  const raw = body.data?.json?.[s.field];
  const value = sane(raw, s.min, s.max);
  if (value === null) throw new Error(`implausible ${s.field}=${JSON.stringify(raw)} from ${s.url} (allowed ${s.min}..${s.max})`);
  const md = body.data?.metadata ?? {};
  return { value, url: md.url ?? md.sourceURL ?? s.url, title: md.title ?? md.ogTitle ?? null };
}

async function firstSane(sources: Source[], key: string): Promise<Hit> {
  const errs: string[] = [];
  for (const s of sources) {
    try { return await scrapeOne(s, key); } catch (e) { errs.push(String((e as Error).message ?? e)); }
  }
  throw new Error(errs.join("; "));
}

/** Scrape every peg (and SOL, for the floors) in parallel. Failed pegs are reported, never filled in. */
export async function scrapeAll(key: string) {
  const now = new Date().toISOString();
  const [sol, ...pegs] = await Promise.allSettled([firstSane([SOL_SOURCE], key), ...PEGS.map((p) => firstSane(p.sources, key))]);
  const solUsd = sol.status === "fulfilled" ? sol.value.value : null;
  const solNote = sol.status === "fulfilled" ? `SOL $${sol.value.value} via ${sol.value.url}` : "";
  const rows: PriceRow[] = [];
  const failed: { mint: string; error: string }[] = [];
  if (sol.status === "rejected") failed.push({ mint: "SOL", error: String(sol.reason?.message ?? sol.reason) });

  PEGS.forEach((p, i) => {
    const res = pegs[i];
    if (res.status === "rejected") return failed.push({ mint: p.mint, error: String(res.reason?.message ?? res.reason) });
    const h = res.value;
    const isFloor = p.sources[0].field === "floor_sol";
    if (isFloor && !solUsd) return failed.push({ mint: p.mint, error: "floor scraped but no SOL/USD price to convert it" });
    const usd = isFloor ? +(h.value * solUsd!).toFixed(2) : h.value;
    const evidence = isFloor
      ? `Floor ${h.value} SOL on ${h.title ?? h.url} × ${solNote} = $${usd}`
      : `${p.unit} = $${h.value} on ${h.title ?? h.url}`;
    rows.push({ mint: p.mint, usd, unit: p.unit, source_url: h.url, source_title: h.title, evidence, fetched_at: now });
  });
  return { rows, failed, solUsd };
}

// Dry run: prints what would be upserted. Self-check of the sanity guard runs first, no key needed.
if (import.meta.main) {
  if (!(sane("$70.38", 5, 2000) === 70.38 && sane(0, 0, 1) === null && sane("abc", 0, 9) === null && sane(3000, 5, 2000) === null)) throw new Error("sane() self-check failed");
  const key = Deno.env.get("FIRECRAWL_API_KEY");
  if (!key) { console.log("sane() ok; FIRECRAWL_API_KEY not set, skipping live scrape"); Deno.exit(0); }
  console.log(JSON.stringify(await scrapeAll(key), null, 2));
}
