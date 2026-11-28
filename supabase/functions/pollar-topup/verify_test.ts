// verifyUsdcPayment: offline cases on synthetic transactions, plus one live check against a real devnet USDC transfer
// (network, so it only runs with NETWORK_TESTS=1: `NETWORK_TESTS=1 deno test -A pollar-topup/verify_test.ts`).
import { Connection, PublicKey } from "npm:@solana/web3.js@^1.98.4";
import { getAssociatedTokenAddressSync } from "npm:@solana/spl-token@0.4.14";
import { assert, assertEquals } from "jsr:@std/assert@1";
import { getParsedTx, type ParsedTx, verifyUsdcPayment } from "./verify.ts";

const USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const RPC = "https://api.devnet.solana.com";
const c = new Connection(RPC, "confirmed");

Deno.test({ name: "live: verifies a real devnet USDC transfer, rejects wrong mint / receiver / stale / underpaid", ignore: !Deno.env.get("NETWORK_TESTS"), fn: async () => {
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
} });

// ───── offline: synthetic transactions ─────
const T = "Treasury1111111111111111111111111111111111", TA = "TreasuryAta11111111111111111111111111111111";
const A = "Alice11111111111111111111111111111111111111", AA = "AliceAta111111111111111111111111111111111111";
const B = "Bob1111111111111111111111111111111111111111", BA = "BobAta11111111111111111111111111111111111111";
const NOW = 2_000_000_000;
type Bal = [idx: number, owner: string, pre: bigint, post: bigint, mint?: string];
function tx(bals: Bal[], over: Partial<{ err: unknown; blockTime: number | null }> = {}): ParsedTx {
  const keys = [A, AA, T, TA, B, BA].map((pubkey) => ({ pubkey }));
  const tb = (b: Bal, v: bigint) => ({ accountIndex: b[0], mint: b[4] ?? USDC, owner: b[1], uiTokenAmount: { amount: String(v) } });
  return {
    blockTime: "blockTime" in over ? over.blockTime! : NOW - 10,
    meta: { err: over.err ?? null, preTokenBalances: bals.map((b) => tb(b, b[2])), postTokenBalances: bals.map((b) => tb(b, b[3])) },
    transaction: { message: { accountKeys: keys } },
  };
}
const pay = (amt: bigint): Bal[] => [[1, A, 5_000_000n, 5_000_000n - amt], [3, T, 0n, amt]];
const check = (t: ParsedTx | null, min = 1_000_000n) => verifyUsdcPayment(t, USDC, T, TA, min, NOW);

Deno.test("accepts an exact 1 USDC payment and names the sender", () => {
  assertEquals(check(tx(pay(1_000_000n))), { ok: true, sender: A, amount: 1_000_000n });
});
Deno.test("overpaying is accepted for the full received amount", () => {
  const v = check(tx(pay(2_500_000n)));
  assert(v.ok && v.amount === 2_500_000n);
});
Deno.test("underpaid, failed, missing, stale and timeless transactions are rejected", () => {
  assert(!check(tx(pay(999_999n))).ok);
  assert(!check(tx(pay(1_000_000n), { err: { InstructionError: [0, "x"] } })).ok);
  assert(!check(null).ok);
  assert(!verifyUsdcPayment(tx(pay(1_000_000n)), USDC, T, TA, 1_000_000n, NOW + 3600).ok);
  assert(!check(tx(pay(1_000_000n), { blockTime: null })).ok);
});
Deno.test("a different mint into the treasury does not count", () => {
  const v = check(tx([[1, A, 5n, 0n, "So11111111111111111111111111111111111111112"], [3, T, 0n, 5_000_000n, "So11111111111111111111111111111111111111112"]]));
  assert(!v.ok);
});
Deno.test("USDC into a treasury-owned account that is not its ATA does not count", () => {
  assert(!check(tx([[1, A, 5_000_000n, 4_000_000n], [5, T, 0n, 1_000_000n]])).ok);
});
Deno.test("two senders funding one payment are rejected (no attributing someone else's money)", () => {
  const v = check(tx([[1, A, 600_000n, 0n], [5, B, 400_000n, 0n], [3, T, 0n, 1_000_000n]]));
  assertEquals(v, { ok: false, reason: "expected exactly one USDC sender" });
});
