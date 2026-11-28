import { assert, assertEquals } from "jsr:@std/assert@1";
import { cleanCallsign, isStaleAiming, parseShot, prizeUsd, shapeState, STALE_AIM_MS } from "./logic.ts";
import { NO_TURN, type Cabinet } from "../_shared/game.ts";

Deno.test("parseShot accepts numbers and numeric strings inside the 0..1000 grid, rounding", () => {
  assertEquals(parseShot({ x: 813, z: 663 }), { x: 813, z: 663 });
  assertEquals(parseShot({ x: "12.6", z: 0 }), { x: 13, z: 0 });
  assertEquals(parseShot({ x: 1000, z: 1000 }), { x: 1000, z: 1000 });
});

Deno.test("parseShot rejects missing, null, empty, boolean, out-of-range and non-object bodies", () => {
  for (const b of [{}, { x: null, z: 5 }, { x: "", z: 5 }, { x: true, z: 5 }, { x: -1, z: 5 }, { x: 5, z: 1001 }, { x: "abc", z: 1 }, null, [1, 2], "x"])
    assert("error" in parseShot(b), `expected rejection for ${JSON.stringify(b)}`);
});

Deno.test("cleanCallsign strips control chars and angle brackets, caps at 32, falls back to 'agent'", () => {
  assertEquals(cleanCallsign({ agentName: "  TestBot\n<b>" }), "TestBotb");
  assertEquals(cleanCallsign({ callsign: "x".repeat(50) }).length, 32);
  assertEquals(cleanCallsign(null), "agent");
  assertEquals(cleanCallsign({ agentName: "\u0000\u0007" }), "agent");
});

Deno.test("a shot is stale only when aiming longer than the limit", () => {
  const at = new Date(1_000_000).toISOString();
  assert(isStaleAiming({ status: "aiming", pending_shot: { at } }, 1_000_000 + STALE_AIM_MS + 1));
  assert(!isStaleAiming({ status: "aiming", pending_shot: { at } }, 1_000_000 + STALE_AIM_MS - 1));
  assert(!isStaleAiming({ status: "ready", pending_shot: { at } }, 9e12));
  assert(!isStaleAiming({ status: "aiming", pending_shot: null }, 9e12));
});

Deno.test("prizeUsd uses token decimals and returns null without a price", () => {
  assertEquals(prizeUsd(0, 750_000n, { dUSDC: { usd: 1 } }), 0.75); // dUSDC has 6 decimals
  assertEquals(prizeUsd(2, 1n, { KOI: { usd: 412.75 } }), 412.75); // KOI is a 0-decimal collectible
  assertEquals(prizeUsd(3, 1n, {}), null);
});

const cab = (over: Partial<Cabinet> = {}): Cabinet => ({
  clawX: 120, clawZ: 120, turnOwner: NO_TURN, turnExpiresAt: 0, round: 10, pendingVrf: false, queue: [], plays: 5, wins: 2,
  capsules: [
    { id: 1, x: 300, z: 300, radius: 45, active: true, kind: 0, mintIdx: 0, amount: 900_000n, slipCount: 0 },
    { id: 2, x: 500, z: 500, radius: 45, active: true, kind: 2, mintIdx: 2, amount: 1n, slipCount: 1 },
    { id: 3, x: 700, z: 700, radius: 45, active: false, kind: 1, mintIdx: 2, amount: 1n, slipCount: 0 },
  ],
  last: {} as Cabinet["last"], ...over,
});
const run = (over: Record<string, unknown> = {}) => ({
  id: "r1", callsign: "bot", status: "ready", phase: "ready", wallet: "W1", shots_total: 3, shots_used: 1, wins: 0, score_usd: "0",
  last_result: null, history: [], error: null, ...over,
});

Deno.test("state: active capsules only, mystery contents and price hidden, shots left counted", () => {
  const s = shapeState(run(), cab(), { dUSDC: { usd: 1 }, KOI: { usd: 400 } }, 0);
  assertEquals(s.capsules.map((c) => c.id), [1, 2]);
  assertEquals(s.capsules[0].usdValue, 0.9);
  assertEquals(s.capsules[1].usdValue, null);
  assert(s.capsules[1].prize.startsWith("sealed mystery"));
  assertEquals(s.shotsLeft, 2);
  assert(s.canShoot);
  assertEquals(s.won, false);
});

Deno.test("state: won flag, finished runs cannot shoot, unreadable cabinet cannot shoot", () => {
  const fin = shapeState(run({ status: "finished", wins: 1, score_usd: "412.75", shots_used: 3 }), cab(), {}, 0);
  assertEquals([fin.won, fin.finished, fin.canShoot, fin.shotsLeft, fin.scoreUsd], [true, true, false, 0, 412.75]);
  const blind = shapeState(run(), null, {}, 0);
  assertEquals(blind.canShoot, false);
  assertEquals(blind.capsules, []);
});

Deno.test("state: turn is reported from the agent's point of view with seconds left", () => {
  // deno-lint-ignore no-explicit-any
  const turn = (c: Cabinet) => shapeState(run(), c, {}, 100).cabinet as any;
  assertEquals([turn(cab({ turnOwner: "W1", turnExpiresAt: 115 })).turn, turn(cab({ turnOwner: "W1", turnExpiresAt: 115 })).secondsLeftInTurn], ["you", 15]);
  assertEquals([turn(cab({ turnOwner: "W2", turnExpiresAt: 50 })).turn, turn(cab({ turnOwner: "W2", turnExpiresAt: 50 })).secondsLeftInTurn], ["another player", 0]);
  assertEquals([turn(cab()).turn, turn(cab()).secondsLeftInTurn], ["nobody", 0]);
});
