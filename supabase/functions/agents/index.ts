// ClawRush Live agent API: any HTTP agent (Byte Arena's byte, or your own) plays the real on-chain cabinet.
// Contract: docs/byte-arena/clawrush-live.md. Spec followed: https://app.bytearena.fun/api/game-spec
//
//   POST /agents/deploy {callsign}      → opens a run, leases a pre-funded devnet wallet, returns apiKey + state
//   GET  /agents/state                  → full state, no side effects (also /agents/runs/:id/state, public)
//   POST /agents/shot {x, z}            → queue, aim and drop at (x,z); resolves in the background
//   POST /agents/wait                   → waits up to 8 s for the shot to resolve, returns state
//   POST /agents/quit                   → ends the run (sticky)
//
// Every queue / move / drop is a real Solana devnet rollup transaction signed by the run's wallet.
import { background, cors, db, json, prices, sha256 } from "../_shared/supa.ts";
import {
  CHUTE, GRID, KIND, erPublic, MINT_KEYS, NO_TURN, OUTCOME, erFor, explorerAddr, explorerTx, ix, keypairFrom, moveTo, readCabinet,
  readProfile, send, sleep, wholeUnits, type Cabinet,
} from "../_shared/game.ts";

const SHOTS = 3;
const LEASE_MIN = 30;
const QUEUE_WAIT_MS = 100_000;
const WATCH_BASE = Deno.env.get("WATCH_BASE") ?? "https://clawrush-live.adoranto737.workers.dev";

// deno-lint-ignore no-explicit-any
type Run = any;

async function ev(run_id: string, kind: string, text: string, sig?: string, layer?: string) {
  await db.from("run_events").insert({ run_id, kind, text, sig: sig ?? null, layer: layer ?? null });
}
async function patch(id: string, fields: Record<string, unknown>) {
  await db.from("agent_runs").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
}

async function runFromAuth(req: Request): Promise<Run | null> {
  const key = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!key) return null;
  const { data } = await db.from("agent_runs").select("*").eq("api_key_hash", await sha256(key)).maybeSingle();
  return data;
}

function describeCapsule(c: Cabinet["capsules"][number], px: Record<string, { usd: number }>) {
  const mystery = c.kind === 2;
  const units = wholeUnits(c.mintIdx, c.amount);
  const usd = mystery ? null : px[MINT_KEYS[c.mintIdx]] ? +(units * px[MINT_KEYS[c.mintIdx]].usd).toFixed(2) : null;
  return {
    id: c.id, x: c.x, z: c.z, radius: c.radius, type: KIND[c.kind],
    prize: mystery ? "sealed mystery: contents hidden on chain until won" : `${units} ${MINT_KEYS[c.mintIdx]}`,
    usdValue: usd, timesSlipped: c.slipCount,
  };
}

async function state(run: Run) {
  const [cab, px] = await Promise.all([readCabinet().catch(() => null), prices()]);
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
      secondsLeftInTurn: cab.turnOwner === NO_TURN ? 0 : Math.max(0, cab.turnExpiresAt - Math.floor(Date.now() / 1000)),
      playersQueued: cab.queue.length,
      totalPlays: cab.plays,
      totalWins: cab.wins,
    } : { error: "cabinet unreadable right now, try again" },
    gripRule: "The claw grabs the capsule whose centre is nearest to where it drops. Grip chance is 85% when the claw is exactly on that capsule's centre and falls linearly to 25% at its edge; outside every capsule's radius it is a miss. A verifiable on-chain random roll then decides held or slipped. A slipped capsule slides toward the prize chute at (900,900), so the next shot at it is easier.",
    capsules,
    lastShot: run.last_result,
    recentShots: (run.history ?? []).slice(-3),
    wallet: me ? { address: me, explorer: explorerAddr(me) } : null,
    error: run.error,
  };
}

async function deploy(req: Request) {
  const body = await req.json().catch(() => ({}));
  const callsign = String(body.agentName ?? body.callsign ?? "agent").slice(0, 32) || "agent";
  const source = String(body.source ?? "byte").slice(0, 16);
  const apiKey = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  const now = new Date();
  const { data: free } = await db.from("agent_wallets").select("pubkey, secret")
    .or(`leased_until.is.null,leased_until.lt.${now.toISOString()}`).limit(8);
  let wallet: string | null = null;
  for (const w of (free ?? []).sort(() => Math.random() - 0.5)) {
    const prof = await readProfile(erPublic, keypairFrom(w.secret).publicKey).catch(() => null);
    if (!prof || prof.credits < SHOTS) continue;
    // claim it only if nobody else did in the meantime
    const { data: got } = await db.from("agent_wallets").update({ leased_until: new Date(Date.now() + LEASE_MIN * 60_000).toISOString() })
      .eq("pubkey", w.pubkey).or(`leased_until.is.null,leased_until.lt.${now.toISOString()}`).select("pubkey");
    if (got?.length) { wallet = w.pubkey; break; }
  }
  if (!wallet) return json({ error: "All agent seats are busy or out of play credits. Try again in a minute." }, 503);
  const { data: run, error } = await db.from("agent_runs").insert({
    api_key_hash: await sha256(apiKey), callsign, source, wallet, shots_total: SHOTS, phase: "ready: pick a capsule",
  }).select("*").single();
  if (error) return json({ error: error.message }, 500);
  await db.from("agent_wallets").update({ leased_run: run.id }).eq("pubkey", wallet);
  await ev(run.id, "deploy", `${callsign} sat down at the cabinet with ${SHOTS} shots (wallet ${wallet.slice(0, 4)}…${wallet.slice(-4)})`);
  return json({ apiKey, run: { id: run.id }, watchUrl: `${WATCH_BASE}/watch/?run=${run.id}`, ...(await state(run)) });
}

async function executeShot(runId: string) {
  const { data: run } = await db.from("agent_runs").select("*").eq("id", runId).single();
  const { data: w } = await db.from("agent_wallets").select("secret").eq("pubkey", run.wallet).single();
  const kp = keypairFrom(w!.secret);
  const me = kp.publicKey.toBase58();
  const target = run.pending_shot as { x: number; z: number };
  const shotNo = run.shots_used + 1;
  try {
    const er = await erFor(kp);
    let cab = await readCabinet(er);
    if (cab.turnOwner !== me) {
      const prof = await readProfile(er, kp.publicKey);
      if (!prof?.inQueue) {
        const sig = await send(er, [await ix.joinQueue(kp.publicKey)], kp);
        await ev(runId, "queue", `Joined the cabinet queue for shot ${shotNo}`, sig, "er");
      }
      const t0 = Date.now();
      while (Date.now() - t0 < QUEUE_WAIT_MS) {
        cab = await readCabinet(er);
        if (cab.turnOwner === me && !cab.pendingVrf) break;
        const pos = cab.queue.indexOf(me);
        await patch(runId, { phase: pos >= 0 ? `queued: ${pos + 1} ahead of you` : "waiting for the turn to start" });
        await sleep(700);
      }
      if (cab.turnOwner !== me) throw new Error("the turn did not reach this agent within 100 s; the shot was not taken");
    }
    await patch(runId, { phase: `aiming at (${target.x}, ${target.z})` });
    const moves = await moveTo(er, kp, { x: cab.clawX, z: cab.clawZ }, target, Math.floor(Date.now() / 1000) % 1_000_000_000);
    if (moves.length) await ev(runId, "aim", `Moved the claw to (${target.x}, ${target.z}) in ${moves.length} on-chain moves`, moves.at(-1), "er");
    const roundAtDrop = (await readCabinet(er)).round;
    const dropSig = await send(er, [await ix.dropClaw(kp.publicKey, Math.floor(Math.random() * 256))], kp, 400_000);
    await ev(runId, "drop", `Dropped the claw. Waiting for the verifiable random grip roll…`, dropSig, "er");
    await patch(runId, { phase: "claw dropped: waiting for the random grip roll" });

    let last = null;
    const t1 = Date.now();
    while (Date.now() - t1 < 40_000) {
      const c = await readCabinet(er);
      if (c.last.player === me && c.last.round >= roundAtDrop && !(c.pendingVrf && c.turnOwner === me)) { last = c.last; break; }
      await sleep(400);
    }
    if (!last) throw new Error("the grip roll did not land within 40 s (the drop can be cancelled on chain after 30 s)");
    const px = await prices();
    const outcome = OUTCOME[last.outcome];
    const units = wholeUnits(last.mintIdx, last.amount);
    const usd = outcome === "HELD" && px[MINT_KEYS[last.mintIdx]] ? +(units * px[MINT_KEYS[last.mintIdx]].usd).toFixed(2) : 0;
    const result = {
      shot: shotNo, aimedAt: target, round: last.round, outcome, capsuleId: last.capsuleId, capsuleType: KIND[last.kind] ?? null,
      alignmentErrorPercent: +(last.alignErrBps / 100).toFixed(1), gripChancePercent: +(last.gripBps / 100).toFixed(1),
      randomRollPercent: +(last.rollBps / 100).toFixed(1),
      prize: outcome === "HELD" ? `${units} ${MINT_KEYS[last.mintIdx]}` : null, usdValue: usd,
      dropTx: explorerTx(dropSig, true),
    };
    const said = outcome === "HELD" ? `WON ${result.prize}${usd ? ` (~$${usd})` : ""}!` : outcome === "SLIP" ? "Grabbed it, but it slipped toward the chute." : "Missed: no capsule under the claw.";
    await ev(runId, "result", `Shot ${shotNo}: ${said} grip ${result.gripChancePercent}% vs roll ${result.randomRollPercent}%`, dropSig, "er");
    const used = run.shots_used + 1;
    const done = used >= run.shots_total;
    await patch(runId, {
      shots_used: used, wins: run.wins + (outcome === "HELD" ? 1 : 0), score_usd: Number(run.score_usd) + usd,
      last_result: result, history: [...(run.history ?? []), result], pending_shot: null, error: null,
      status: done ? "finished" : "ready", phase: done ? "run over" : "ready: pick a capsule",
      ...(done ? { finished_at: new Date().toISOString() } : {}),
    });
    if (done) await finish(runId, run.wallet, "used all shots");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await ev(runId, "error", `Shot ${shotNo} failed: ${msg}`);
    await patch(runId, { status: "ready", phase: "ready: the last shot failed, it was not counted", pending_shot: null, error: msg });
  }
}

async function finish(runId: string, wallet: string, why: string) {
  await db.from("agent_wallets").update({ leased_until: null, leased_run: null }).eq("pubkey", wallet);
  const { data: r } = await db.from("agent_runs").select("wins, score_usd, callsign").eq("id", runId).single();
  await ev(runId, "finish", `${r?.callsign} is done (${why}): ${r?.wins} wins, ~$${Number(r?.score_usd ?? 0).toFixed(2)} in prizes`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const path = new URL(req.url).pathname.replace(/^.*\/agents/, "") || "/";
  try {
    if (path === "/deploy" && req.method === "POST") return await deploy(req);

    // Public, keyless read for the spectator page: /runs/:id/state
    const pub = path.match(/^\/runs\/([0-9a-f-]{36})\/state$/);
    if (pub) {
      const { data: run } = await db.from("agent_runs").select("*").eq("id", pub[1]).maybeSingle();
      return run ? json(await state(run)) : json({ error: "no such run" }, 404);
    }

    const run = await runFromAuth(req);
    if (!run) return json({ error: "Missing or unknown bearer key. Call POST /deploy first and send Authorization: Bearer <apiKey>." }, 401);

    if (path === "/state" && req.method === "GET") return json(await state(run));

    if (path === "/shot" && req.method === "POST") {
      if (run.status === "finished") return json({ ...(await state(run)), error: "The run is over; no more shots." }, 409);
      if (run.status === "aiming") return json({ ...(await state(run)), error: "A shot is already in flight. Call wait." }, 409);
      if (run.shots_used >= run.shots_total) return json({ ...(await state(run)), error: "No shots left." }, 409);
      const b = await req.json().catch(() => ({}));
      const x = Math.round(Number(b.x)), z = Math.round(Number(b.z));
      if (!Number.isFinite(x) || !Number.isFinite(z) || x < 0 || x > GRID || z < 0 || z > GRID)
        return json({ ...(await state(run)), error: `x and z must be whole numbers from 0 to ${GRID}; got x=${b.x}, z=${b.z}` }, 400);
      // Atomic: only a ready run moves to aiming (a repeated call after a timeout is rejected, never applied twice).
      const { data: claimed } = await db.from("agent_runs").update({ status: "aiming", pending_shot: { x, z, at: new Date().toISOString() }, phase: "joining the queue", error: null, updated_at: new Date().toISOString() })
        .eq("id", run.id).eq("status", "ready").select("*");
      if (!claimed?.length) return json({ ...(await state(run)), error: "A shot is already in flight. Call wait." }, 409);
      await ev(run.id, "aim", `${run.callsign} calls the shot at (${x}, ${z})`);
      background(executeShot(run.id));
      return json(await state(claimed[0]));
    }

    if (path === "/wait" && req.method === "POST") {
      const t0 = Date.now();
      let cur = run;
      // A shot whose background worker died (deploy, wall-clock limit) must not leave the run stuck in "aiming".
      const at = Date.parse(run.pending_shot?.at ?? "");
      if (run.status === "aiming" && Number.isFinite(at) && Date.now() - at > 180_000) {
        await patch(run.id, { status: "ready", phase: "ready: the last shot timed out and was not counted", pending_shot: null, error: "shot timed out on the server" });
        await ev(run.id, "error", "The last shot timed out on the server and was not counted");
        const { data } = await db.from("agent_runs").select("*").eq("id", run.id).single();
        cur = data;
      }
      while (Date.now() - t0 < 8_000 && cur.status === "aiming") {
        await sleep(800);
        const { data } = await db.from("agent_runs").select("*").eq("id", run.id).single();
        cur = data;
      }
      return json(await state(cur));
    }

    if (path === "/quit" && req.method === "POST") {
      if (run.status !== "finished") {
        await patch(run.id, { status: "finished", phase: "run over (quit)", finished_at: new Date().toISOString() });
        await finish(run.id, run.wallet, "quit");
      }
      const { data } = await db.from("agent_runs").select("*").eq("id", run.id).single();
      return json(await state(data));
    }
    return json({ error: `Unknown route ${req.method} ${path}. Routes: POST /deploy, GET /state, POST /shot {x,z}, POST /wait, POST /quit` }, 404);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
