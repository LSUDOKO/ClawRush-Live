import { assertEquals } from "jsr:@std/assert@1";
import { roundRow } from "./row.ts";
import type { Last } from "../_shared/game.ts";

const last = (over: Partial<Last>): Last => ({
  round: 138, player: "P", capsuleId: 45, kind: 1, alignErrBps: 0, gripBps: 8500, rollBps: 4210, outcome: 1, mintIdx: 2, amount: 1n,
  ts: 1_795_000_000, clawX: 813, clawZ: 663, ...over,
});

Deno.test("a held collectible is valued at the Firecrawl floor price", () => {
  const r = roundRow(last({}), { KOI: { usd: 412.75 } }, true, "TestBot");
  assertEquals([r.outcome, r.mint, r.amount, r.usd_value, r.is_agent, r.callsign, r.capsule_kind], ["HELD", "KOI", 1, 412.75, true, "TestBot", "collectible"]);
  assertEquals(r.ts, new Date(1_795_000_000_000).toISOString());
});

Deno.test("slips and misses carry no prize or value", () => {
  for (const outcome of [2, 3]) {
    const r = roundRow(last({ outcome }), { KOI: { usd: 412.75 } }, false, null);
    assertEquals([r.mint, r.amount, r.usd_value], [null, null, null]);
  }
});

Deno.test("a held prize with no price snapshot is indexed with a null value, never a guess", () => {
  assertEquals(roundRow(last({ mintIdx: 0, amount: 500_000n, kind: 0 }), {}, false, null).usd_value, null);
  assertEquals(roundRow(last({ mintIdx: 0, amount: 500_000n, kind: 0 }), {}, false, null).amount, 0.5);
});
