// Live prize prices via Firecrawl.
//   GET  /prices          -> { rows, stale, newest }
//   POST /prices/refresh  -> rate-limited re-scrape (skips if newest row < 10 min old), upserts prize_prices.
import { cors, db, json } from "../_shared/supa.ts";
import { scrapeAll } from "./scrape.ts";

const STALE_MS = 15 * 60_000;
const MIN_REFRESH_MS = 10 * 60_000;

async function current() {
  const { data, error } = await db.from("prize_prices").select("*").order("mint");
  if (error) throw new Error(`could not read prize_prices: ${error.message}`);
  const rows = data ?? [];
  const newest = rows.reduce((m, r) => Math.max(m, Date.parse(r.fetched_at)), 0);
  return { rows, newest: newest ? new Date(newest).toISOString() : null, ageMs: newest ? Date.now() - newest : Infinity };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const path = new URL(req.url).pathname.replace(/^.*\/prices/, "") || "/";
  try {
    if (req.method === "GET" && path === "/") {
      const c = await current();
      return json({ rows: c.rows, newest: c.newest, stale: c.ageMs > STALE_MS });
    }
    if (req.method === "POST" && path === "/refresh") {
      const c = await current();
      // ponytail: age check, not a lock. Simultaneous stale-page visitors can each trigger one scrape (25 credits);
      // add a lock row (update ... where locked_until < now() returning) if that shows up in Firecrawl usage.
      if (c.ageMs < MIN_REFRESH_MS) {
        return json({ refreshed: false, reason: "Prices were refreshed less than 10 minutes ago.", rows: c.rows, newest: c.newest, stale: false });
      }
      const key = Deno.env.get("FIRECRAWL_API_KEY");
      if (!key) return json({ error: "FIRECRAWL_API_KEY is not set on the server, so prices can't be refreshed.", rows: c.rows }, 503);

      // A source that fails keeps its previous row; floors need this run's SOL price, else they keep theirs too.
      const { rows, failed, solUsd } = await scrapeAll(key);
      if (rows.length) {
        const { error } = await db.from("prize_prices").upsert(rows, { onConflict: "mint" });
        if (error) throw new Error(`could not save prices: ${error.message}`);
      }
      const after = await current();
      return json({ refreshed: rows.length > 0, updated: rows.map((r) => r.mint), failed, solUsd, rows: after.rows, newest: after.newest, stale: after.ageMs > STALE_MS },
        rows.length ? 200 : 502);
    }
    return json({ error: `No route for ${req.method} ${path}. Use GET /prices or POST /prices/refresh.` }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: `Price service failed: ${(e as Error).message ?? e}` }, 500);
  }
});
