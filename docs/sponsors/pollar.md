# Pollar in ClawRush Live

Pollar is how a player with no crypto wallet gets in. They sign in with Google (or GitHub, or email OTP), Pollar gives them a
Solana wallet, and they buy a play pass in USDC with the network fee sponsored by Pollar. ClawRush verifies the payment
on chain and funds the player's in-browser play wallet with devnet gas. Won prizes can be cashed out back to the Pollar wallet.

SDK: `@pollar/react@0.12.0` + `@pollar/core@0.12.0` (SDK API v3). Docs: https://docs.pollar.xyz/docs

## Which cluster

The Pollar app's environment decides the Solana cluster. The request can't choose it
([Chain Support](https://docs.pollar.xyz/docs/core-concepts/chain-support)):

| Key prefix | Pollar mode | Solana cluster | USDC mint |
|---|---|---|---|
| `pub_testnet_` | Test mode | **devnet** | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (Circle devnet USDC) |
| `pub_mainnet_` | Live | mainnet-beta | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |

ClawRush uses a **Test mode** key, so everything runs on one cluster (devnet): payment, gas top-up, game and prizes.
`app/src/lib/pollar.ts` reads the cluster from the key prefix. If a Live key is used:
- The pass is paid and verified on mainnet (set `POLLAR_SOLANA_RPC` and `USDC_MINT` on the function).
- Gas is still devnet SOL.
- Cash out is disabled with an explanation, because devnet prizes can't move to a mainnet address.

## Flow

```
 Browser (static Next.js)                     Pollar                         Supabase edge fn            Solana devnet
 ────────────────────────                     ──────                         ────────────────            ─────────────
 [Play with Google] ─ openLoginModal() ─────▶ OAuth / email OTP
                     ◀── session + wallets[] (one per chain; SOLANA wallet = Pollar address)
 [Buy play pass · 1 USDC]
   sendPayment({chain:'SOLANA', destination: TREASURY,
                amount:'1000000', mint: USDC}) ▶ builds + signs transfer,
                                                GAS wallet pays the fee ────────────────────────────────────────▶ USDC → treasury ATA
                     ◀── { status:'success'|'pending', hash }
   POST /functions/v1/pollar-topup {paymentSig: hash, playWallet: burner} ──▶ getTransaction(hash) ◀─── parsed tx
                                                                             verify (below)
                                                                             insert pollar_topups (PK = sig)
                                                                             treasury ─ 0.02 SOL ─────▶ play wallet
                     ◀── { ok, topupSigs:[sig] } ────────────────────────────  status = done
 play wallet: faucet dUSDC → join_queue / move / drop (existing game, ER + VRF)
 [Cash out to my Pollar wallet]
   play wallet signs SPL transfers of dGEM / KOI / ROBO (idempotent ATA create) ───────────────────────────────▶ Pollar address
```

## What the edge function verifies on chain

`supabase/functions/pollar-topup/index.ts` takes `POST {paymentSig, playWallet}`. It never trusts amounts or senders sent by the client.
The pure check lives in `verify.ts` and is tested against a real devnet transfer in `verify_test.ts`.

1. It fetches the transaction itself, with raw JSON-RPC `getTransaction` (`jsonParsed`, commitment `confirmed`,
   `maxSupportedTransactionVersion: 1`), from `POLLAR_SOLANA_RPC` (default devnet). It retries for about 15 s while
   the transaction lands. If the transaction is still not found, it answers `409 {retry:true}` and records nothing.
2. The transaction must have succeeded (`meta.err === null`).
3. It must have a `blockTime` that is at most 1 hour old.
4. The treasury's USDC associated token account must have gained **at least `PLAY_PASS_USDC`** (1 USDC = 1 000 000 base units).
   The gain is computed from the runtime's `pre/postTokenBalances`, so Transfer, TransferChecked and an ATA created in the
   same transaction all count. Only the configured USDC mint counts.
5. There must be exactly one USDC sender (the owner whose balance fell). That is the Pollar wallet. If `POLLAR_SECRET_KEY`
   is set, the sender must be in this app's `sdkWallets` (Pollar Server API `GET /v3/wallets`). If it isn't set, the check
   is skipped and the row's `reason` says so.
6. Replays are blocked by `pollar_topups.payment_sig` (primary key). The row is inserted before any SOL moves, so two
   concurrent requests can't both win.
   - Rejected payments are recorded too (`status = rejected`, with `reason`).
   - If the gas transfer itself fails, the row is marked `error`, and the same payment may retry.
7. It sends 0.02 devnet SOL (`TOPUP_LAMPORTS`) from the treasury to `playWallet`, then records `status = done` and `topup_sigs`.

**Known limit (front-running).** A payment signature is public on chain. Someone watching the treasury could submit a
payer's signature with their own `playWallet` before the payer does, and take the 0.02 devnet SOL. On devnet that is an
accepted risk. The fix is to send the user's Pollar access token with the request, validate it with Server API
`POST /v3/tokens/verify` (`POLLAR_SECRET_KEY`), and require the token's Solana wallet to equal the on-chain sender.

dUSDC for play still comes from the in-game faucet. The pass buys the gas that the setup transactions need.

## Treasury

- Public key: `5oRiqz8uJvBYaq3xJnXtLPKr6NT9stHuof9Y35oPRD1`. It is set in `app/src/lib/pollar.ts` and can be overridden with
  `NEXT_PUBLIC_POLLAR_TREASURY`.
- Its devnet USDC ATA is already created.
- The keypair is in `keys/treasury.json`, which is git-ignored.
- It was funded with 0.3 devnet SOL, which covers about 14 passes. Top it up with
  `solana transfer -ud 5oRiqz8uJvBYaq3xJnXtLPKr6NT9stHuof9Y35oPRD1 1 --allow-unfunded-recipient`.

## Live setup (done through the Pollar MCP gateway)

The ClawRush Live app was configured programmatically through Pollar's MCP gateway (`https://mcp.api.pollar.xyz/mcp`,
Personal Access Token), not by hand:

| Step | Gateway tool | Result |
|---|---|---|
| Create app | `create_application` | "ClawRush Live", Test mode (`network: testnet`) |
| Chains | `update_chains` | `["SOLANA"]` (devnet) |
| Wallets | `update_wallet_provisioning` | `AT_LOGIN`: every Google sign-in gets a Solana wallet |
| App wallet | `create_app_wallet` | Solana GLOBAL wallet `J28nZNRGf56h6Br9CgqVRrYgptSds2E3amKEKrHLJ6Sx` |
| USDC | `enable_asset` | devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, `sponsor_transfer: true` |
| Origins + redirects | `update_application_domains`, `update_application_redirect_uris` | the workers.dev site and `http://localhost:3000` |
| Keys | `create_api_key` | publishable key in the site build, secret key as the `POLLAR_SECRET_KEY` edge secret |
| Check | `check_application_readiness` | `ready: true` (3/3 required steps) |

Verified: `GET sdk.api.pollar.xyz/v3/applications/config` with the publishable key answers the app config from the live
origin and `403 ORIGIN_NOT_ALLOWED` from any other origin; `GET server.api.pollar.xyz/v3/wallets` with the secret key
answers 200, so `pollar-topup` checks every payment's sender against this app's real Pollar wallets.

## Secrets and deploy

```bash
# TREASURY_SECRET = base58 of keys/treasury.json, piped so it is never printed
npx supabase secrets set TREASURY_SECRET="$(node -e 'const b=require("bs58");console.log((b.default??b).encode(Uint8Array.from(require("./keys/treasury.json"))))')"
# optional: check the sender really is one of this app's Pollar wallets
npx supabase secrets set POLLAR_SECRET_KEY=sec_testnet_...
# only for a Live (mainnet) Pollar app:
# npx supabase secrets set POLLAR_SOLANA_RPC=https://api.mainnet-beta.solana.com USDC_MINT=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
npx supabase functions deploy pollar-topup
```

Run the `node -e` command from the repo root, where `bs58` resolves from `node_modules`. Optional env: `PLAY_PASS_USDC`
(default `1000000`), `TOPUP_LAMPORTS` (default `20000000`), `SOLANA_RPC` (devnet RPC for the gas transfer).

Frontend: set `NEXT_PUBLIC_POLLAR_KEY=pub_testnet_...` in `app/.env.local` and in the build environment.

## Pollar dashboard (dashboard.pollar.xyz)

1. Use a **Test mode** app and copy its publishable key (`pub_testnet_…`).
2. **Wallets > Settings > Enabled chains:** enable **Solana**. Create the wallet at login.
3. **Users > Sign-in:** enable Google (and GitHub / email if wanted).
4. **Wallets > Tokens:** enable devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.
5. **Wallets > Sponsored fees:** turn on **sponsor transfers** for that USDC. The GAS wallet then pays the fee and creates the
   recipient ATA, and the user needs no SOL.
6. **Developers > Websites:**
   - **Allowed origins:** add `http://localhost:3000` and the deployed origin
     (e.g. `https://clawrush-live.adoranto737.workers.dev`).
   - **Allowed redirect URIs:** add the same origins. While this list is empty, every OAuth login fails with
     `APPLICATION_HAS_NO_REDIRECT_URIS`.
7. The user needs devnet USDC in their Pollar wallet: https://faucet.circle.com (Solana devnet). The SDK's balance modal
   links to it. Paying without any USDC returns `TX_NO_TRUSTLINE`, which the panel explains.

## Files

- `app/src/lib/pollar.ts`: key, cluster, USDC mint, treasury, price, `requestTopUp()`, `prizeBalances()`, `cashOut()`.
- `app/src/components/PollarLogin.tsx`: `<PollarPanel playWallet onToppedUp>`. It shows a disabled card without a key.
- `app/src/components/PollarPanelInner.tsx`: the SDK provider and panel UI, loaded client-side only.
- `supabase/functions/pollar-topup/`: `index.ts` (the function), `verify.ts` (pure check), `verify_test.ts`.
