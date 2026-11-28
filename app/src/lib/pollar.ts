// Pollar (social login → Solana wallet → sponsored USDC payment) config + the two client-side money paths.
// Disabled, never crashing, when NEXT_PUBLIC_POLLAR_KEY is missing. Docs: docs/sponsors/pollar.md
import { PublicKey, Transaction, type Keypair } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MINTS, MINT_KEYS, base } from "@/lib/chain";
import { fnHeaders, fnUrl, supabaseReady } from "@/lib/supabase";

export const POLLAR_KEY = process.env.NEXT_PUBLIC_POLLAR_KEY ?? "";
export const pollarEnabled = POLLAR_KEY.length > 0;
/** The cluster follows the key: a Test-mode key (`pub_testnet_`) is Solana devnet, a Live key (`pub_mainnet_`) is mainnet-beta. */
export const POLLAR_CLUSTER: "devnet" | "mainnet-beta" = POLLAR_KEY.startsWith("pub_mainnet_") ? "mainnet-beta" : "devnet";
/** Circle USDC on the Pollar cluster (devnet mint per docs.pollar.xyz, chain-support / tokens). */
export const USDC_MINT = process.env.NEXT_PUBLIC_POLLAR_USDC_MINT
  ?? (POLLAR_CLUSTER === "devnet" ? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" : "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
/** ClawRush treasury: receives play-pass USDC, pays the 0.02 devnet SOL gas top-up (keys/treasury.json). */
export const TREASURY = process.env.NEXT_PUBLIC_POLLAR_TREASURY ?? "5oRiqz8uJvBYaq3xJnXtLPKr6NT9stHuof9Y35oPRD1";
/** Play pass price in USDC base units (6 decimals): 1 USDC. Must match PLAY_PASS_USDC on the edge function. */
export const PLAY_PASS_USDC = 1_000_000n;
/** Prizes live on devnet; cash-out is only possible when the Pollar wallet is on devnet too. */
export const cashOutPossible = POLLAR_CLUSTER === "devnet";
export const explorerTx = (sig: string, cluster: string = POLLAR_CLUSTER) =>
  `https://explorer.solana.com/tx/${sig}${cluster === "devnet" ? "?cluster=devnet" : ""}`;

export type TopUpResult = { ok: true; topupSigs: string[]; reason?: string } | { ok: false; error: string; retry?: boolean };

/** Ask the edge function to verify the payment on chain and fund the play wallet with devnet gas. Retries while the tx lands. */
export async function requestTopUp(paymentSig: string, playWallet: string): Promise<TopUpResult> {
  if (!supabaseReady) return { ok: false, error: "Supabase is not configured" };
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(`${fnUrl}/pollar-topup`, {
      method: "POST", headers: { ...fnHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ paymentSig, playWallet }),
    });
    const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    if (r.ok) return { ok: true, topupSigs: j.topupSigs ?? [], reason: j.reason };
    if (!j.retry) return { ok: false, error: j.error ?? `HTTP ${r.status}` };
    await new Promise((res) => setTimeout(res, 4000));
  }
  return { ok: false, error: "payment not confirmed yet, try again in a minute", retry: true };
}

export type PrizeBalance = { key: (typeof MINT_KEYS)[number]; mint: PublicKey; amount: bigint };

/** Raw prize-token balances of the play wallet's base-layer token accounts. */
export async function prizeBalances(owner: PublicKey): Promise<PrizeBalance[]> {
  return Promise.all(MINTS.map(async (mint, i) => {
    try {
      const b = await base.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner, true));
      return { key: MINT_KEYS[i], mint, amount: BigInt(b.value.amount) };
    } catch { return { key: MINT_KEYS[i], mint, amount: 0n }; }
  }));
}

/** Send every non-zero prize balance (optionally including dUSDC, the play currency) from the burner to `dest`. One devnet tx, burner pays. */
export async function cashOut(burner: Keypair, dest: PublicKey, includePlayCurrency = false): Promise<string | null> {
  if (!cashOutPossible) throw new Error("Pollar wallet is not on devnet; prizes cannot move there");
  const tx = new Transaction();
  for (const b of await prizeBalances(burner.publicKey)) {
    if (b.amount === 0n || (b.key === "dUSDC" && !includePlayCurrency)) continue;
    const from = getAssociatedTokenAddressSync(b.mint, burner.publicKey, true);
    const to = getAssociatedTokenAddressSync(b.mint, dest, true);
    tx.add(createAssociatedTokenAccountIdempotentInstruction(burner.publicKey, to, dest, b.mint));
    tx.add(createTransferInstruction(from, to, burner.publicKey, b.amount));
  }
  if (tx.instructions.length === 0) return null;
  tx.feePayer = burner.publicKey;
  const bh = await base.getLatestBlockhash("confirmed");
  tx.recentBlockhash = bh.blockhash;
  tx.sign(burner);
  const sig = await base.sendRawTransaction(tx.serialize());
  await base.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  return sig;
}
