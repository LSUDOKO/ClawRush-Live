// Pure check of a parsed Solana transaction: did `treasury` receive >= `minAmount` of `mint`, recently, successfully?
// No RPC, no env: unit-tested in verify_test.ts against a real devnet transaction.

type TokenBal = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } };
/** The jsonParsed `getTransaction` result (raw RPC, so v0 and v1 transactions both parse). */
export type ParsedTx = {
  blockTime: number | null;
  meta: { err: unknown; preTokenBalances?: TokenBal[] | null; postTokenBalances?: TokenBal[] | null } | null;
  transaction: { message: { accountKeys: { pubkey: string }[] } };
};

/** Fetch with raw JSON-RPC: web3.js 1.x refuses transaction version 1, which devnet now carries. */
export async function getParsedTx(rpc: string, sig: string): Promise<ParsedTx | null> {
  const r = await fetch(rpc, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction",
      params: [sig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 }] }),
  });
  const j = await r.json();
  if (j.error) throw new Error(`RPC getTransaction: ${j.error.message}`);
  return j.result ?? null;
}

export type Verdict = { ok: true; sender: string; amount: bigint } | { ok: false; reason: string };

export function verifyUsdcPayment(
  tx: ParsedTx | null, mint: string, treasury: string, treasuryAta: string, minAmount: bigint, nowSec: number, maxAgeSec = 3600,
): Verdict {
  if (!tx || !tx.meta) return { ok: false, reason: "transaction not found" };
  if (tx.meta.err !== null) return { ok: false, reason: "transaction failed on chain" };
  if (!tx.blockTime) return { ok: false, reason: "transaction has no block time" };
  if (nowSec - tx.blockTime > maxAgeSec) return { ok: false, reason: "payment is older than 1 hour" };

  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey);
  // Net change per USDC token account, from the runtime's own pre/post balances (covers Transfer, TransferChecked, ATA created in-tx).
  const delta = new Map<number, { owner: string; d: bigint }>();
  for (const b of tx.meta.preTokenBalances ?? []) {
    if (b.mint !== mint) continue;
    delta.set(b.accountIndex, { owner: b.owner ?? "", d: -BigInt(b.uiTokenAmount.amount) });
  }
  for (const b of tx.meta.postTokenBalances ?? []) {
    if (b.mint !== mint) continue;
    const prev = delta.get(b.accountIndex)?.d ?? 0n;
    delta.set(b.accountIndex, { owner: b.owner ?? "", d: prev + BigInt(b.uiTokenAmount.amount) });
  }
  let received = 0n;
  const senders = new Map<string, bigint>();
  for (const [idx, { owner, d }] of delta) {
    if (owner === treasury && keys[idx] === treasuryAta) received += d;
    else if (d < 0n) senders.set(owner, (senders.get(owner) ?? 0n) + d);
  }
  if (received < minAmount) return { ok: false, reason: `treasury received ${received} base units of USDC, needs ${minAmount}` };
  if (senders.size !== 1) return { ok: false, reason: "expected exactly one USDC sender" };
  const [sender] = senders.keys();
  return { ok: true, sender, amount: received };
}
