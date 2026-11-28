// Pure parts of the agent API: request validation and the state an agent sees. No DB, no RPC: tested in logic_test.ts.
import { CHUTE, GRID, KIND, MINT_KEYS, NO_TURN, explorerAddr, wholeUnits, type Cabinet } from "../_shared/game.ts";

// deno-lint-ignore no-explicit-any
export type Run = any;
export type Prices = Record<string, { usd: number }>;
/** A shot in "aiming" longer than this has lost its background worker (deploy, wall-clock limit). */
export const STALE_AIM_MS = 180_000;

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === "object" && !Array.isArray(b) ? b as Record<string, unknown> : {});

/** Callsign shown to spectators: printable, trimmed, 1-32 chars. */
export function cleanCallsign(body: unknown): string {
  const b = obj(body);
  // deno-lint-ignore no-control-regex
  const s = String(b.agentName ?? b.callsign ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 32);
  return s || "agent";
}

/** {x, z} as whole grid numbers in [0, GRID], or an error message. Rejects null, "", booleans and non-numeric strings. */
export function parseShot(body: unknown): { x: number; z: number } | { error: string } {
  const b = obj(body);
  const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
  const x = Math.round(num(b.x)), z = Math.round(num(b.z));
  if (!Number.isFinite(x) || !Number.isFinite(z) || x < 0 || x > GRID || z < 0 || z > GRID)
    return { error: `x and z must be whole numbers from 0 to ${GRID}; got x=${JSON.stringify(b.x)}, z=${JSON.stringify(b.z)}` };
  return { x, z };
}

export function isStaleAiming(run: Run, nowMs: number): boolean {
  const at = Date.parse(run?.pending_shot?.at ?? "");
  return run?.status === "aiming" && Number.isFinite(at) && nowMs - at > STALE_AIM_MS;
}

/** USD value of a prize, or null when the mint has no price yet. */
export function prizeUsd(mintIdx: number, amount: bigint, px: Prices): number | null {
  const p = px[MINT_KEYS[mintIdx]];
  return p ? +(wholeUnits(mintIdx, amount) * p.usd).toFixed(2) : null;
}

export function describeCapsule(c: Cabinet["capsules"][number], px: Prices) {
  const mystery = c.kind === 2;
  return {
    id: c.id, x: c.x, z: c.z, radius: c.radius, type: KIND[c.kind],
    prize: mystery ? "sealed mystery: contents hidden on chain until won" : `${wholeUnits(c.mintIdx, c.amount)} ${MINT_KEYS[c.mintIdx]}`,
    usdValue: mystery ? null : prizeUsd(c.mintIdx, c.amount, px), timesSlipped: c.slipCount,
  };
}

export const GRIP_RULE = "The claw grabs the capsule whose centre is nearest to where it drops. Grip chance is 85% when the claw is exactly on that capsule's centre and falls linearly to 25% at its edge; outside every capsule's radius it is a miss. A verifiable on-chain random roll then decides held or slipped. A slipped capsule slides toward the prize chute at (900,900), so the next shot at it is easier.";

/** Everything an agent sees about its run. `cab` is null when the rollup could not be read. */
export function shapeState(run: Run, cab: Cabinet | null, px: Prices, nowSec: number) {
  const me = run.wallet as string;
  const capsules = cab ? cab.capsules.filter((c) => c.active).map((c) => describeCapsule(c, px)) : [];
  const shotsLeft = Math.max(0, run.shots_total - run.shots_used);
  const finished = run.status === "finished";
  const canShoot = run.status === "ready" && shotsLeft > 0 && capsules.length > 0;
  let turn = "nobody";
  if (cab && cab.turnOwner !== NO_TURN) turn = cab.turnOwner === me ? "you" : "another player";
  return {
    runId: run.id,
    callsign: run.callsign,
    status: run.status,
    phase: run.phase,
    finished,
    canShoot,
    shotsLeft,
    shotsUsed: run.shots_used,
    wins: run.wins,
    won: run.wins > 0,
    scoreUsd: Number(run.score_usd),
    hint: finished ? "The run is over." : canShoot
      ? "Pick a capsule and call shot with its exact x and z. A dead-centre hit gives the best grip."
      : run.status === "aiming" ? "Your shot is in flight on chain. Call wait until status is ready or finished." : "Nothing to do but wait.",
    cabinet: cab ? {
      floor: { width: GRID, depth: GRID, note: "x grows to the right, z grows toward the front; (0,0) is back-left" },
      prizeChute: CHUTE,
      claw: { x: cab.clawX, z: cab.clawZ },
      turn,
      secondsLeftInTurn: cab.turnOwner === NO_TURN ? 0 : Math.max(0, cab.turnExpiresAt - nowSec),
      playersQueued: cab.queue.length,
      totalPlays: cab.plays,
      totalWins: cab.wins,
    } : { error: "cabinet unreadable right now, try again" },
    gripRule: GRIP_RULE,
    capsules,
    lastShot: run.last_result,
    recentShots: (run.history ?? []).slice(-3),
    wallet: me ? { address: me, explorer: explorerAddr(me) } : null,
    error: run.error,
  };
}
