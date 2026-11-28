// Runs verifyUsdcPayment against a real recent devnet USDC transfer.
//   cd supabase/functions && deno test -A pollar-topup/verify_test.ts
import { Connection, PublicKey } from "npm:@solana/web3.js@^1.98.4";
import { getAssociatedTokenAddressSync } from "npm:@solana/spl-token@0.4.14";
import { getParsedTx, verifyUsdcPayment } from "./verify.ts";

const USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const RPC = "https://api.devnet.solana.com";
const c = new Connection(RPC, "confirmed");

Deno.test("verifies a real devnet USDC transfer, rejects wrong mint / receiver / stale / underpaid", async () => {
  const sigs = await c.getSignaturesForAddress(new PublicKey(USDC), { limit: 40 });
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await getParsedTx(RPC, s.signature).catch(() => null);
    await new Promise((r) => setTimeout(r, 400)); // public devnet RPC rate limit
    const meta = tx?.meta;
    if (!tx || !meta || !tx.blockTime) continue;
    // Find a USDC account whose balance went up and whose owner holds it as its ATA.
    const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey);
    const pre = new Map((meta.preTokenBalances ?? []).filter((b) => b.mint === USDC).map((b) => [b.accountIndex, BigInt(b.uiTokenAmount.amount)]));
    const recv = (meta.postTokenBalances ?? []).find((b) => {
      if (b.mint !== USDC || !b.owner) return false;
      const ata = getAssociatedTokenAddressSync(new PublicKey(USDC), new PublicKey(b.owner), true).toBase58();
      return keys[b.accountIndex] === ata && BigInt(b.uiTokenAmount.amount) > (pre.get(b.accountIndex) ?? 0n);
    });
    if (!recv?.owner) continue;
    const ata = keys[recv.accountIndex];
    const got = BigInt(recv.uiTokenAmount.amount) - (pre.get(recv.accountIndex) ?? 0n);
    const now = tx.blockTime + 60;
    const v = verifyUsdcPayment(tx, USDC, recv.owner, ata, got, now);
    if (!v.ok && v.reason === "expected exactly one USDC sender") continue; // mint-to / multi-party tx: try the next one
    if (!v.ok) throw new Error(`expected ok, got ${v.reason} for ${s.signature}`);
    if (v.amount !== got) throw new Error("amount mismatch");
    console.log(`ok ${s.signature}: ${v.sender} -> ${recv.owner} ${got}`);
    const bad = [
      verifyUsdcPayment(tx, "So11111111111111111111111111111111111111112", recv.owner, ata, 1n, now),
      verifyUsdcPayment(tx, USDC, "11111111111111111111111111111111", ata, 1n, now),
      verifyUsdcPayment(tx, USDC, recv.owner, ata, got, tx.blockTime + 3601),
      verifyUsdcPayment(tx, USDC, recv.owner, ata, got + 1n, now),
      verifyUsdcPayment(null, USDC, recv.owner, ata, 1n, now),
    ];
    for (const b of bad) if (b.ok) throw new Error("expected rejection");
    return;
  }
  throw new Error("no suitable recent devnet USDC transfer found");
});
