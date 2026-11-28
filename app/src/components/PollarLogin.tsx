"use client";
// "Play with Google" via Pollar: social login → Pollar Solana wallet → 1 USDC play pass (fee sponsored by Pollar)
// → edge function verifies it on chain and sends the in-browser play wallet 0.02 devnet SOL for gas.
// Also "Cash out": prize tokens from the play wallet to the user's Pollar Solana address.
//
// Self-contained: the Pollar SDK provider is mounted inside the panel, client-side only (ssr:false), so nothing
// else needs wrapping. Missing NEXT_PUBLIC_POLLAR_KEY → a disabled card; the SDK is never loaded.
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import type { PublicKey } from "@solana/web3.js";
import { pollarEnabled } from "@/lib/pollar";

export type PollarPanelProps = {
  /** The in-browser play wallet (burner) that receives the gas top-up and holds won prizes; null if none yet. */
  playWallet: PublicKey | null;
  /** Called after a top-up landed, so the caller can refresh balances. */
  onToppedUp?: () => void;
};

/** Optional pass-through for symmetry; PollarPanel already carries its own provider, so no wrap is required. */
export const PollarProvider = ({ children }: { children: ReactNode }) => <>{children}</>;

const Inner = dynamic(() => import("./PollarPanelInner"), {
  ssr: false,
  loading: () => <Card><p className="text-xs text-white/70">Loading Pollar…</p></Card>,
});

export function PollarPanel(props: PollarPanelProps) {
  if (!pollarEnabled) {
    return (
      <Card>
        <button className="btn3d btn-violet h-11 text-sm opacity-50" disabled>Play with Google (Pollar)</button>
        <p className="text-center text-xs text-white/70">Pollar not configured: set NEXT_PUBLIC_POLLAR_KEY to enable social login.</p>
      </Card>
    );
  }
  return <Inner {...props} />;
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="panel flex flex-col gap-2 px-4 py-3 text-sm">{children}</div>;
}

export default PollarPanel;
