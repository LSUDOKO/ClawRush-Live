// Pure: the leaderboard row for one resolved on-chain round. Tested in row_test.ts.
import { KIND, MINT_KEYS, OUTCOME, wholeUnits, type Last } from "../_shared/game.ts";

export function roundRow(l: Last, px: Record<string, { usd: number }>, isAgent: boolean, callsign: string | null) {
  const outcome = OUTCOME[l.outcome];
  const held = outcome === "HELD";
  const units = wholeUnits(l.mintIdx, l.amount);
  const p = px[MINT_KEYS[l.mintIdx]];
  return {
    round: l.round, player: l.player, is_agent: isAgent, callsign, outcome, capsule_kind: KIND[l.kind] ?? null,
    mint: held ? MINT_KEYS[l.mintIdx] : null, amount: held ? units : null, usd_value: held && p ? +(units * p.usd).toFixed(2) : null,
    grip_bps: l.gripBps, roll_bps: l.rollBps, align_err_bps: l.alignErrBps, ts: new Date(l.ts * 1000).toISOString(),
  };
}
