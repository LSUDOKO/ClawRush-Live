// scrapeAll with fetch stubbed by recorded Firecrawl v2 /scrape response shapes. No network.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { PEGS, sane, scrapeAll } from "./scrape.ts";

type Reply = { status?: number; json?: Record<string, unknown> };
function withFetch(byUrl: (url: string) => Reply, fn: () => Promise<void>) {
  return async () => {
    const real = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = ((_: string, init?: RequestInit) => {
      const url = JSON.parse(String(init?.body)).url as string;
      calls.push(url);
      const r = byUrl(url);
      const body = r.json === undefined ? { success: false, error: "boom" } : { success: true, data: { json: r.json, metadata: { url, title: `T ${url}` } } };
      return Promise.resolve(new Response(JSON.stringify(body), { status: r.status ?? 200 }));
    }) as typeof fetch;
    try { await fn(); } finally { globalThis.fetch = real; }
  };
}
const ok = (url: string): Reply => {
  if (url.includes("/solana")) return { json: { price_usd: "$70.46" } };
  if (url.includes("usd-coin")) return { json: { price_usd: 1.0001 } };
  if (url.includes("pudgy")) return { json: { price_usd: 0.0043 } };
  if (url.includes("claynosaurz")) return { json: { floor_sol: 5.858 } };
  if (url.includes("mad_lads")) return { json: { floor_sol: 9.64 } };
  return {};
};

Deno.test("sane() parses $ and commas, rejects zero, NaN and out-of-range", () => {
  assertEquals(sane("$1,234.5", 0, 5000), 1234.5);
  assertEquals(sane(0, 0, 1), null);
  assertEquals(sane("abc", 0, 9), null);
  assertEquals(sane(3000, 5, 2000), null);
  assertEquals(sane(undefined, 0, 9), null);
});

Deno.test("every peg is priced; NFT floors are converted with this run's SOL price", withFetch(ok, async () => {
  const { rows, failed, solUsd } = await scrapeAll("k");
  assertEquals(failed, []);
  assertEquals(solUsd, 70.46);
  assertEquals(rows.map((r) => r.mint).sort(), PEGS.map((p) => p.mint).sort());
  const koi = rows.find((r) => r.mint === "KOI")!;
  assertEquals(koi.usd, +(5.858 * 70.46).toFixed(2));
  assert(koi.evidence.includes("5.858 SOL") && koi.evidence.includes("SOL $70.46"));
  assertEquals(rows.find((r) => r.mint === "dGEM")!.usd, 0.0043);
}));

Deno.test("an implausible value fails that peg only and is never written", withFetch((u) => u.includes("usd-coin") ? { json: { price_usd: 7 } } : ok(u), async () => {
  const { rows, failed } = await scrapeAll("k");
  assert(!rows.some((r) => r.mint === "dUSDC"));
  assertEquals(failed.map((f) => f.mint), ["dUSDC"]);
  assert(failed[0].error.includes("implausible"));
}));

Deno.test("no SOL price: floors are reported failed, coin pegs still update", withFetch((u) => u.includes("/solana") ? { status: 500 } : ok(u), async () => {
  const { rows, failed, solUsd } = await scrapeAll("k");
  assertEquals(solUsd, null);
  assertEquals(rows.map((r) => r.mint).sort(), ["dGEM", "dUSDC"]);
  assertEquals(failed.map((f) => f.mint).sort(), ["KOI", "ROBO", "SOL"]);
}));
