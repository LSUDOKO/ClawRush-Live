// Agent wallet pool: pre-funded devnet wallets the agent API signs with, so an agent run starts instantly.
// Each wallet: funded with devnet SOL, player profile, faucet dUSDC, play credits bought, profile delegated.
//   npx tsx scripts/agent_pool.ts            # create / top up POOL (default 4) wallets in keys/agents/
//   UPLOAD=1 npx tsx scripts/agent_pool.ts   # also upsert them into Supabase agent_wallets (needs .env)
// Every step is a real devnet / ER transaction; signatures are printed.
import fs from "fs";
import path from "path";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";
import { ROOT, base, loadKeypair, loadOrCreateKeypair, sleep } from "./lib/common.ts";
import { Player, fund } from "./lib/client.ts";

const POOL = Number(process.env.POOL ?? 4);
const CREDITS = Number(process.env.CREDITS ?? 20);
const st = JSON.parse(fs.readFileSync(path.join(ROOT, "app/src/lib/devnet.json"), "utf8"));
const admin = loadKeypair("~/.config/solana/id.json");

function loadEnv() {
  const f = path.join(ROOT, ".env");
  if (!fs.existsSync(f)) return {} as Record<string, string>;
  return Object.fromEntries(fs.readFileSync(f, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
}

const ready: Keypair[] = [];
for (let i = 0; i < POOL; i++) {
  const kp = loadOrCreateKeypair(`keys/agents/agent-${i}.json`);
  const p = new Player(kp, st);
  console.log(`\n── agent-${i} ${kp.publicKey.toBase58()}`);
  const bal = await base.getBalance(kp.publicKey);
  if (bal < 0.03e9) console.log("  fund", (await fund(admin, kp.publicKey, 0.05)).sig);
  await p.connect();
  if (await p.isDelegated()) {
    const prof = await p.profileEr();
    console.log(`  already delegated, credits ${prof.credits}`);
    ready.push(kp);
    continue;
  }
  await p.ensureProfile();
  const prof = await p.pg.account.playerProfile.fetch(p.profile);
  if (prof.credits < CREDITS) {
    if ((await p.usdcBalance()) < BigInt(CREDITS - prof.credits) * 1_000_000n) await p.faucet();
    await p.buyCredits(CREDITS - prof.credits);
  }
  await p.delegate();
  for (const l of p.log) console.log(`  ${l.step.padEnd(22)} ${l.layer} ${l.sig}`);
  ready.push(kp);
  await sleep(500);
}

if (process.env.UPLOAD) {
  const env = loadEnv();
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("UPLOAD=1 needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env");
  const rows = ready.map((k) => ({ pubkey: k.publicKey.toBase58(), secret: bs58.encode(k.secretKey) }));
  const r = await fetch(`${url}/rest/v1/agent_wallets?on_conflict=pubkey`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify(rows),
  });
  console.log(`\nuploaded ${rows.length} wallets to Supabase: HTTP ${r.status}`);
}
console.log(`\npool ready: ${ready.length} wallets`);
