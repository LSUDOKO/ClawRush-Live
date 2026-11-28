"use client";
// Loaded only in the browser by PollarLogin.tsx (next/dynamic, ssr:false), and only when the key is set.
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { PollarProvider, usePollar } from "@pollar/react";
import "@pollar/react/styles.css";
import { loadBurner } from "@/lib/burner";
import {
  PLAY_PASS_USDC, POLLAR_CLUSTER, POLLAR_KEY, TREASURY, USDC_MINT, cashOut, cashOutPossible, explorerTx, prizeBalances, requestTopUp,
  type PrizeBalance,
} from "@/lib/pollar";
import { Card, type PollarPanelProps } from "./PollarLogin";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export default function PollarPanelInner(props: PollarPanelProps) {
  return (
    <PollarProvider client={{ apiKey: POLLAR_KEY }}>
      <Panel {...props} />
    </PollarProvider>
  );
}

function Panel({ playWallet, onToppedUp }: PollarPanelProps) {
  const { isAuthenticated, verified, wallets, openLoginModal, logout, sendPayment, openWalletBalanceModal } = usePollar();
  const sol = wallets.find((w) => w.chain === "SOLANA")?.address ?? null;
  const [busy, setBusy] = useState<"" | "pay" | "cash">("");
  const [msg, setMsg] = useState<{ text: string; link?: string } | null>(null);
  const [prizes, setPrizes] = useState<PrizeBalance[]>([]);

  // The panel only gets a PublicKey; cash-out needs the burner's keypair, so it works only when playWallet IS the burner.
  const burner = typeof window !== "undefined" ? loadBurner() : null;
  const burnerIsPlay = !!burner && !!playWallet && burner.publicKey.equals(playWallet);

  const playKey = playWallet?.toBase58() ?? "";
  useEffect(() => {
    if (!playKey || !cashOutPossible) return;
    prizeBalances(new PublicKey(playKey)).then(setPrizes).catch(() => {});
  }, [playKey, busy]);

  const buyPass = async () => {
    if (!sol || !playWallet) return;
    setBusy("pay"); setMsg({ text: "Paying 1 USDC from your Pollar wallet (fee sponsored)…" });
    try {
      const out = await sendPayment({ chain: "SOLANA", destination: TREASURY, amount: PLAY_PASS_USDC.toString(), mint: USDC_MINT });
      if (out.status === "cosign_pending") return setMsg({ text: "Approve the payment in the Pollar prompt, then try again." });
      if (out.status === "error") {
        if (out.code === "TX_NO_TRUSTLINE") {
          return setMsg({ text: `Your Pollar wallet has no ${POLLAR_CLUSTER} USDC yet. Get some from Circle's faucet, then retry.`, link: "https://faucet.circle.com" });
        }
        return setMsg({ text: `Payment failed: ${out.message ?? out.details ?? out.code ?? "unknown error"}` });
      }
      setMsg({ text: "Paid. Verifying on chain and sending gas to your play wallet…", link: explorerTx(out.hash) });
      const t = await requestTopUp(out.hash, playWallet.toBase58());
      if (!t.ok) return setMsg({ text: `Top-up failed: ${t.error}`, link: explorerTx(out.hash) });
      setMsg({ text: "Play pass active: 0.02 devnet SOL sent to your play wallet. Grab dUSDC from the faucet and play!", link: explorerTx(t.topupSigs[0], "devnet") });
      onToppedUp?.();
    } catch (e) {
      setMsg({ text: `Payment failed: ${(e as Error).message}` });
    } finally { setBusy(""); }
  };

  const doCashOut = async () => {
    if (!burner || !sol) return;
    setBusy("cash"); setMsg({ text: "Sending your prizes to your Pollar wallet…" });
    try {
      const sig = await cashOut(burner, new PublicKey(sol));
      setMsg(sig ? { text: "Prizes sent to your Pollar wallet.", link: explorerTx(sig, "devnet") } : { text: "No prizes to cash out yet." });
    } catch (e) {
      setMsg({ text: `Cash out failed: ${(e as Error).message}` });
    } finally { setBusy(""); }
  };

  const prizeCount = prizes.filter((p) => p.key !== "dUSDC" && p.amount > 0n).length;

  if (!isAuthenticated) {
    return (
      <Card>
        <button className="btn3d btn-violet h-11 text-sm" onClick={openLoginModal}>Play with Google (Pollar)</button>
        <p className="text-center text-xs text-white/70">Google, GitHub or email. Pollar gives you a Solana wallet: no seed phrase, no extension.</p>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <button className="pill text-xs" onClick={openWalletBalanceModal} title={sol ?? ""}>
          Pollar · {sol ? short(sol) : "creating Solana wallet…"} · {POLLAR_CLUSTER}
        </button>
        <button className="underline text-xs" onClick={logout}>Sign out</button>
      </div>
      <button className="btn3d btn-gold h-11 text-sm" disabled={!verified || !sol || !playWallet || !!busy} onClick={buyPass}>
        {busy === "pay" ? "Paying…" : "Buy play pass · 1 USDC"}
      </button>
      {!playWallet && <p className="text-xs text-white/70">Create a play wallet first: the pass funds its gas.</p>}
      {POLLAR_CLUSTER !== "devnet" && (
        <p className="text-xs text-white/70">Your pass is paid in mainnet USDC; the game and its gas top-up run on Solana devnet.</p>
      )}
      <button className="btn3d btn-lime h-11 text-sm" disabled={!cashOutPossible || !burnerIsPlay || !sol || !prizeCount || !!busy} onClick={doCashOut}>
        {busy === "cash" ? "Sending…" : `Cash out ${prizeCount ? `${prizeCount} prize${prizeCount > 1 ? "s" : ""} ` : ""}to my Pollar wallet`}
      </button>
      {!cashOutPossible && <p className="text-xs text-white/70">Cash out is off: prizes live on devnet but this Pollar app runs on mainnet.</p>}
      {cashOutPossible && playWallet && !burnerIsPlay && <p className="text-xs text-white/70">Cash out works from the in-browser play wallet only.</p>}
      {msg && (
        <p className="text-xs text-white/80">
          {msg.text} {msg.link && <a className="underline text-[var(--gold)]" href={msg.link} target="_blank" rel="noreferrer">view</a>}
        </p>
      )}
    </Card>
  );
}
