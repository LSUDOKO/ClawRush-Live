// Pollar play pass → devnet gas top-up.
//
//   POST /pollar-topup {paymentSig, playWallet}
//
// 1. Fetch `paymentSig` from the cluster Pollar runs on (POLLAR_SOLANA_RPC, default devnet) and verify it ourselves:
//    confirmed, succeeded, <= 1 h old, >= PLAY_PASS_USDC of USDC into the treasury's USDC ATA, one sender.
// 2. If POLLAR_SECRET_KEY is set: the sender must be one of this app's Pollar SDK wallets (Server API GET /v3/wallets).
// 3. Claim the signature (primary key on pollar_topups = no replays), then send 0.02 devnet SOL from TREASURY_SECRET
//    to the player's in-browser play wallet. Row ends `done` (with topup_sigs), `rejected` (bad payment, with reason)
//    or `error` (gas transfer failed; the same payment may be retried).
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "npm:@solana/web3.js@^1.98.4";
import { getAssociatedTokenAddressSync } from "npm:@solana/spl-token@0.4.14";
import bs58 from "npm:bs58@6.0.0";
import { cors, db, json } from "../_shared/supa.ts";
import { getParsedTx, verifyUsdcPayment } from "./verify.ts";

const DEVNET = Deno.env.get("SOLANA_RPC") ?? "https://api.devnet.solana.com";
const POLLAR_RPC = Deno.env.get("POLLAR_SOLANA_RPC") ?? DEVNET;
const USDC_MINT = Deno.env.get("USDC_MINT") ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const PRICE = BigInt(Deno.env.get("PLAY_PASS_USDC") ?? "1000000");
const GAS_LAMPORTS = Number(Deno.env.get("TOPUP_LAMPORTS") ?? "20000000"); // 0.02 SOL
const POLLAR_SECRET = Deno.env.get("POLLAR_SECRET_KEY") ?? "";

const devnet = new Connection(DEVNET, "confirmed");

function treasuryKp(): Keypair | null {
  const s = Deno.env.get("TREASURY_SECRET");
  try { return s ? Keypair.fromSecretKey(bs58.decode(s)) : null; } catch { return null; }
}

async function fetchTx(sig: string) {
  for (let i = 0; i < 5; i++) {
    const tx = await getParsedTx(POLLAR_RPC, sig).catch(() => null);
    if (tx) return tx;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return null;
}

/** true / false, or null when the Server API key is not configured (check skipped, recorded in `reason`). */
async function isPollarWallet(addr: string): Promise<boolean | null> {
  if (!POLLAR_SECRET) return null;
  const r = await fetch("https://server.api.pollar.xyz/v3/wallets", { headers: { "x-pollar-api-key": POLLAR_SECRET } });
  if (!r.ok) throw new Error(`Pollar Server API ${r.status}`);
  const j = await r.json();
  return (j.content?.sdkWallets ?? []).some((w: { public_key: string }) => w.public_key === addr);
}

const reject = async (payment_sig: string, play_wallet: string, pollar_wallet: string, reason: string, usdc = 0n) => {
  await db.from("pollar_topups").upsert(
    { payment_sig, play_wallet, pollar_wallet, usdc_amount: Number(usdc) / 1e6, status: "rejected", reason },
    { onConflict: "payment_sig", ignoreDuplicates: true },
  );
  return json({ error: reason }, 400);
};

Deno.serve(async (req) => {
  try {
    return await handle(req);
  } catch (e) {
    console.error("pollar-topup", e);
    return json({ error: `top-up service error: ${(e as Error).message ?? e}` }, 500);
  }
});

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST {paymentSig, playWallet}" }, 405);
  const kp = treasuryKp();
  if (!kp) return json({ error: "TREASURY_SECRET is not configured" }, 500);
  const treasury = kp.publicKey.toBase58();

  const raw = await req.json().catch(() => null);
  const body = raw && typeof raw === "object" ? raw : {};
  const paymentSig = String(body.paymentSig ?? "");
  let play: PublicKey;
  try { play = new PublicKey(String(body.playWallet ?? "")); } catch { return json({ error: "playWallet is not a Solana address" }, 400); }
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(paymentSig)) return json({ error: "paymentSig is not a Solana signature" }, 400);
  if (play.toBase58() === treasury) return json({ error: "playWallet cannot be the treasury" }, 400);

  const { data: seen } = await db.from("pollar_topups").select("status, topup_sigs").eq("payment_sig", paymentSig).maybeSingle();
  // `error` = verified but the gas transfer failed: the same payment may retry.
  if (seen && seen.status !== "error") return json({ error: `payment already used (${seen.status})`, topupSigs: seen.topup_sigs }, 409);

  const tx = await fetchTx(paymentSig);
  // Not landed yet (SDK can answer `pending`): tell the client to retry, record nothing.
  if (!tx) return json({ error: "payment not found on chain yet", retry: true }, 409);

  const treasuryAta = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), kp.publicKey, true).toBase58();
  const v = verifyUsdcPayment(tx, USDC_MINT, treasury, treasuryAta, PRICE, Math.floor(Date.now() / 1000));
  if (!v.ok) return reject(paymentSig, play.toBase58(), "", v.reason);

  let reason: string | null = null;
  try {
    const known = await isPollarWallet(v.sender);
    if (known === false) return reject(paymentSig, play.toBase58(), v.sender, "sender is not a Pollar wallet of this app", v.amount);
    if (known === null) reason = "sender not checked against Pollar (POLLAR_SECRET_KEY unset)";
  } catch (e) {
    return json({ error: `could not check sender with Pollar: ${(e as Error).message}`, retry: true }, 503);
  }

  // ponytail: payment sigs are public, so a watcher could claim someone's sig for their own playWallet (0.02 devnet SOL at stake).
  // Upgrade: require the caller's Pollar access token, POST /v3/tokens/verify, and match its Solana wallet to v.sender.
  // Claim: the primary key makes this the single winner for this signature.
  const row = { pollar_wallet: v.sender, play_wallet: play.toBase58(), usdc_amount: Number(v.amount) / 1e6, status: "pending", reason };
  const claim = seen
    ? await db.from("pollar_topups").update(row).eq("payment_sig", paymentSig).eq("status", "error").select("payment_sig")
    : await db.from("pollar_topups").insert({ payment_sig: paymentSig, ...row }).select("payment_sig");
  if (claim.error || (claim.data ?? []).length !== 1) return json({ error: "payment already used" }, 409);

  try {
    const t = new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: play, lamports: GAS_LAMPORTS }));
    t.feePayer = kp.publicKey;
    const bh = await devnet.getLatestBlockhash("confirmed");
    t.recentBlockhash = bh.blockhash;
    t.sign(kp);
    const sig = await devnet.sendRawTransaction(t.serialize());
    await devnet.confirmTransaction({ signature: sig, ...bh }, "confirmed");
    await db.from("pollar_topups").update({ status: "done", topup_sigs: [sig] }).eq("payment_sig", paymentSig);
    return json({ ok: true, pollarWallet: v.sender, usdc: v.amount, topupSigs: [sig], lamports: GAS_LAMPORTS, reason });
  } catch (e) {
    const msg = `top-up failed: ${(e as Error).message}`;
    await db.from("pollar_topups").update({ status: "error", reason: msg }).eq("payment_sig", paymentSig);
    return json({ error: msg }, 500);
  }
}
