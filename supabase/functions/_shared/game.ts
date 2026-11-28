// On-chain game client for edge functions (Deno). Every call is a real Solana devnet / ER transaction.
// Mirrors app/src/lib/chain.ts and scripts/lib/client.ts.
import anchor from "npm:@coral-xyz/anchor@0.32.1";
import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
} from "npm:@solana/web3.js@^1.98.4";
import nacl from "npm:tweetnacl@1.0.3";
import bs58 from "npm:bs58@6.0.0";
import idl from "./idl.json" with { type: "json" };
import dev from "./devnet.json" with { type: "json" };

export const BASE_URL = Deno.env.get("SOLANA_RPC") ?? "https://api.devnet.solana.com";
export const ER_URL = Deno.env.get("ER_URL") ?? "https://devnet-tee.magicblock.app";
export const PROGRAM_ID = new PublicKey(dev.programId);
export const CABINET_ID = dev.cabinetId as number;
export const MINT_KEYS = ["dUSDC", "dGEM", "KOI", "ROBO"] as const;
export const MINT_DECIMALS = [6, 6, 0, 0];
export const KIND = ["token", "collectible", "mystery"] as const;
export const OUTCOME = ["NONE", "HELD", "SLIP", "MISS"] as const;
export const GRID = 1000, CHUTE = { x: 900, z: 900 }, MAX_STEP = 80;
const VRF_QUEUE = new PublicKey("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");

export const base = new Connection(BASE_URL, "confirmed");
export const erPublic = new Connection(ER_URL, "confirmed");
const s = (x: string) => new TextEncoder().encode(x);
const pda = (seeds: Uint8Array[]) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];
export const configPda = pda([s("config"), Uint8Array.of(CABINET_ID)]);
export const cabinetPda = pda([s("cabinet"), Uint8Array.of(CABINET_ID)]);
export const playerPda = (w: PublicKey) => pda([s("player"), Uint8Array.of(CABINET_ID), w.toBytes()]);

const dummy = { publicKey: PublicKey.default, signTransaction: <T,>(t: T) => Promise.resolve(t), signAllTransactions: <T,>(t: T[]) => Promise.resolve(t) };
// deno-lint-ignore no-explicit-any
export const program = new anchor.Program(idl as any, new anchor.AnchorProvider(base, dummy as any, { commitment: "confirmed" }));
// deno-lint-ignore no-explicit-any
const M = program.methods as any;

export const keypairFrom = (secret58: string) => Keypair.fromSecretKey(bs58.decode(secret58));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const erCache = new Map<string, Connection>();
// Private-rollup login (challenge -> signed -> token). Same flow as the rollup SDK's getAuthToken,
// inlined because that helper's dynamic bs58 import breaks under Deno's npm interop.
async function erToken(kp: Keypair): Promise<string> {
  const pk = kp.publicKey.toBase58();
  const c = await (await fetch(`${ER_URL}/auth/challenge?pubkey=${pk}`)).json();
  if (typeof c.challenge !== "string" || !c.challenge) throw new Error(`rollup login challenge failed: ${c.error ?? "no challenge"}`);
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(c.challenge), kp.secretKey));
  const r = await fetch(`${ER_URL}/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pubkey: pk, challenge: c.challenge, signature }),
  });
  const j = await r.json();
  if (r.status !== 200 || typeof j.token !== "string") throw new Error(`rollup login failed: ${j.error ?? r.status}`);
  return j.token;
}

export async function erFor(kp: Keypair): Promise<Connection> {
  const k = kp.publicKey.toBase58();
  const hit = erCache.get(k);
  if (hit) return hit;
  const token = await erToken(kp);
  const c = new Connection(`${ER_URL}?token=${token}`, "confirmed");
  erCache.set(k, c);
  return c;
}

export async function send(conn: Connection, ixs: TransactionInstruction[], kp: Keypair, cu?: number): Promise<string> {
  const tx = new Transaction();
  if (cu) tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: cu }));
  tx.add(...ixs);
  tx.feePayer = kp.publicKey;
  const bh = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = bh.blockhash;
  tx.sign(kp);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
  const r = await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  if (r.value.err) throw new Error(`Transaction failed: ${JSON.stringify(r.value.err)}`);
  return sig;
}

// ───── Decoding ─────
export type Capsule = { id: number; x: number; z: number; radius: number; active: boolean; kind: number; mintIdx: number; amount: bigint; slipCount: number };
export type Last = { round: number; player: string; capsuleId: number; kind: number; alignErrBps: number; gripBps: number; rollBps: number; outcome: number; mintIdx: number; amount: bigint; ts: number; clawX: number; clawZ: number };
export type Cabinet = { clawX: number; clawZ: number; capsules: Capsule[]; turnOwner: string; turnExpiresAt: number; round: number; pendingVrf: boolean; queue: string[]; plays: number; wins: number; last: Last };
// deno-lint-ignore no-explicit-any
const big = (b: any) => BigInt(b.toString());
// deno-lint-ignore no-explicit-any
export function decodeCabinet(data: any): Cabinet {
  // deno-lint-ignore no-explicit-any
  const c: any = program.coder.accounts.decode("cabinetState", data as any);
  const q: string[] = [];
  for (let i = 0; i < c.qLen; i++) q.push(c.queue[(c.qHead + i) % c.queue.length].toBase58());
  return {
    clawX: c.clawX, clawZ: c.clawZ, round: Number(c.round), pendingVrf: c.pendingVrf, queue: q,
    // deno-lint-ignore no-explicit-any
    capsules: c.capsules.map((k: any, i: number) => ({ ...k, id: k.id ?? i, amount: big(k.amount) })),
    turnOwner: c.turnOwner.toBase58(), turnExpiresAt: Number(c.turnExpiresAt), plays: Number(c.plays), wins: Number(c.wins),
    last: { ...c.last, round: Number(c.last.round), player: c.last.player.toBase58(), amount: big(c.last.amount), ts: Number(c.last.ts) },
  };
}
export async function readCabinet(conn: Connection = erPublic): Promise<Cabinet> {
  const a = await conn.getAccountInfo(cabinetPda);
  if (!a) throw new Error("cabinet not found on the rollup");
  return decodeCabinet(a.data);
}
export type Profile = { credits: number; plays: number; wins: number; inQueue: boolean; pending: bigint[] };
export async function readProfile(conn: Connection, w: PublicKey): Promise<Profile | null> {
  const a = await conn.getAccountInfo(playerPda(w));
  if (!a) return null;
  // deno-lint-ignore no-explicit-any
  const p: any = program.coder.accounts.decode("playerProfile", a.data as any);
  return { credits: p.credits, plays: p.plays, wins: p.wins, inQueue: p.inQueue, pending: p.pending.map(big) };
}
export const NO_TURN = PublicKey.default.toBase58();
export const wholeUnits = (mintIdx: number, amount: bigint) => Number(amount) / 10 ** MINT_DECIMALS[mintIdx];

// ───── Instructions (ER) ─────
export const ix = {
  joinQueue: (w: PublicKey) => M.joinQueue().accountsPartial({ signer: w, profile: playerPda(w), config: configPda, cabinet: cabinetPda }).instruction(),
  moveClaw: (w: PublicKey, dx: number, dz: number, seq: number) => M.moveClaw(dx, dz, seq).accountsPartial({ signer: w, profile: playerPda(w), cabinet: cabinetPda }).instruction(),
  dropClaw: (w: PublicKey, seed: number) => M.dropClawPublic(seed).accountsPartial({ signer: w, profile: playerPda(w), config: configPda, cabinet: cabinetPda, oracleQueue: VRF_QUEUE }).instruction(),
};

/** Moves the claw from `from` to `to` in MAX_STEP chunks, sent back to back. Returns the signatures. */
export async function moveTo(er: Connection, kp: Keypair, from: { x: number; z: number }, to: { x: number; z: number }, seq0: number): Promise<string[]> {
  let { x, z } = from;
  const sends: Promise<string>[] = [];
  let seq = seq0;
  while (x !== to.x || z !== to.z) {
    const dx = Math.max(-MAX_STEP, Math.min(MAX_STEP, to.x - x));
    const dz = Math.max(-MAX_STEP, Math.min(MAX_STEP, to.z - z));
    x += dx; z += dz;
    const p = send(er, [await ix.moveClaw(kp.publicKey, dx, dz, seq++)], kp);
    p.catch(() => {});
    sends.push(p);
    await sleep(60);
  }
  return Promise.all(sends);
}

export const explorerTx = (sig: string, er = false) =>
  er ? `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(ER_URL)}` : `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
export { Keypair, PublicKey, SystemProgram };
