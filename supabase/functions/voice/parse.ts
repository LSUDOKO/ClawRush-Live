// Voice-command parser: Scribe transcript -> claw moves. Pure and deterministic; tested in parse_test.ts.
export type Command = { type: "move"; dx: number; dz: number } | { type: "drop" };
const STEP = 80;
const DIRS: Record<string, [number, number]> = {
  left: [-1, 0], right: [1, 0], write: [1, 0], rite: [1, 0],
  up: [0, -1], back: [0, -1], backward: [0, -1], backwards: [0, -1], forward: [0, 1], forwards: [0, 1], down: [0, 1],
};
const DROP = new Set(["drop", "drops", "dropped", "grab", "grabbed", "grabs", "catch", "release", "dropit", "grabit"]);
const BIG = new Set(["lot", "lots", "far", "much", "way", "loads"]);
const SMALL = new Set(["little", "bit", "tiny", "slightly", "touch", "nudge", "smidge"]);
const NUMS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, twice: 2, thrice: 3, double: 2, triple: 3 };

/** Turns "left left, move right a lot, a little up, drop" into grid moves. Pure and deterministic. */
export function parseCommands(transcript: string): Command[] {
  const words = transcript.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const out: Command[] = [];
  let pending: number | null = null; // modifier said before the direction ("a little left")
  let last: { cmd: Command & { type: "move" }; dir: [number, number]; mult: number; fixed: boolean } | null = null;
  const setMult = (m: number) => {
    if (last && !last.fixed) {
      last.mult = m; last.fixed = true;
      last.cmd.dx = Math.round(last.dir[0] * STEP * m); last.cmd.dz = Math.round(last.dir[1] * STEP * m);
    } else pending = m;
  };
  for (const w of words) {
    if (DIRS[w]) {
      const dir = DIRS[w], mult = pending ?? 1;
      const cmd = { type: "move" as const, dx: Math.round(dir[0] * STEP * mult) || 0, dz: Math.round(dir[1] * STEP * mult) || 0 };
      out.push(cmd);
      last = { cmd, dir, mult, fixed: pending !== null };
      pending = null;
    } else if (DROP.has(w)) {
      out.push({ type: "drop" }); last = null; pending = null;
    } else if (BIG.has(w)) setMult(3);
    else if (SMALL.has(w)) setMult(0.5);
    else if (NUMS[w] && last) setMult(NUMS[w]);
    else if (/^\d+$/.test(w) && last) setMult(Math.min(Number(w), 12));
  }
  // Nothing after a drop matters: the claw is already going down.
  const d = out.findIndex((c) => c.type === "drop");
  return d >= 0 ? out.slice(0, d + 1) : out;
}
