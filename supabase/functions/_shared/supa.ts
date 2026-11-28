import { createClient } from "npm:@supabase/supabase-js@2.49.4";

export const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status, headers: { ...cors, "Content-Type": "application/json" },
  });

export async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** USD value of one whole unit of each prize mint, from the Firecrawl price snapshot. */
export async function prices(): Promise<Record<string, { usd: number; source: string }>> {
  const { data } = await db.from("prize_prices").select("mint, usd, source_url");
  return Object.fromEntries((data ?? []).map((r) => [r.mint, { usd: Number(r.usd), source: r.source_url }]));
}

/** Run background work after the response (Supabase Edge Runtime), or inline when served locally by Deno. */
// deno-lint-ignore no-explicit-any
export function background(p: Promise<unknown>) {
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p);
  else p.catch((e) => console.error("background task failed", e));
}
