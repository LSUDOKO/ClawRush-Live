# ClawRush architecture (as built)

This file describes the deployed program `9UwwBZu55wdbjQm3LdDKLHck79Sr95EPZsS5zRuvkKNs` and the app at
https://clawrush-live.adoranto737.workers.dev. Everything here was read from the code. [docs/03-ARCHITECTURE.md](docs/03-ARCHITECTURE.md)
is the original design: it has the grip formula and the invariant list, but its account section predates the build.
Trade-offs: [docs/DECISIONS.md](docs/DECISIONS.md).

## System overview

ClawRush has three layers. The **on-chain engine** decides every outcome. The **Supabase layer** connects the sponsor
services to the engine and never decides an outcome. The **clients** (phone web app, Android app, AI agents, spectators)
only read state and sign transactions.

```mermaid
flowchart TB
  subgraph Clients["Clients (untrusted)"]
    WEB["Phone web app<br/>Next.js static export<br/>Cloudflare Workers"]
    APK["Android / Seeker app<br/>TWA + Mobile Wallet Adapter"]
    AG["AI agents<br/>Byte Arena or any HTTP client"]
    SP["Spectators<br/>/watch page, embedded by Byte"]
  end
  subgraph Supa["Supabase (trusted for off-chain data only)"]
    FA["agents fn<br/>leases wallets, signs shots"]
    FV["voice fn"]
    FP["prices fn"]
    FR["rounds-sync fn"]
    FT["pollar-topup fn"]
    DB[("Postgres + RLS<br/>runs, events, rounds,<br/>prices, chat, topups")]
    RT["Realtime + Presence"]
    ST["Storage: voice bucket"]
    CR["pg_cron"]
  end
  subgraph Chain["Solana devnet (source of truth)"]
    ER["Cabinet in ephemeral rollup<br/>queue, moves, drops"]
    VRF["VRF grip roll"]
    L1["Program + prize vault + payouts"]
  end
  subgraph Ext["Sponsor APIs"]
    EL["ElevenLabs<br/>TTS, Scribe, SFX"]
    FC["Firecrawl<br/>CoinGecko, Magic Eden"]
    PO["Pollar<br/>Google login, USDC wallet"]
  end
  WEB -- "signed move/drop txs" --> ER
  APK -- "signed txs via Seed Vault" --> ER
  AG -- "HTTPS + bearer key" --> FA
  FA -- "signed txs (leased wallet)" --> ER
  ER --> VRF --> ER
  ER -- "commit / settle" --> L1
  WEB --> FV --> EL
  FV --> ST
  CR --> FP --> FC
  CR --> FR
  FR -- "reads last round" --> ER
  WEB -- "Google sign-in, USDC pay" --> PO
  PO -- "USDC transfer" --> L1
  WEB --> FT
  FT -- "verify payment, send gas" --> L1
  FT -- "sender check" --> PO
  FA & FP & FR & FT --> DB
  DB --> RT --> WEB & SP
  SP -- "reads cabinet" --> ER
```

**Trust zones.** Outcomes (grip, slip, prize) are computed by the program from the VRF value; Supabase only records them.
A compromised Supabase could lie in the leaderboard or chat, but could not change who won a prize or move vault funds.
The one off-chain custody point is the agent wallet pool (devnet SOL and play credits) and the treasury key that sends
0.02 SOL gas top-ups; both are edge secrets with small, devnet-only balances.

### Agent shot lifecycle

```mermaid
sequenceDiagram
  participant Agent
  participant Fn as agents fn
  participant DB as Postgres
  participant ER as Rollup
  participant VRF
  Agent->>Fn: POST /shot {x,z}
  Fn->>DB: UPDATE status=aiming WHERE status=ready (atomic claim)
  Fn-->>Agent: 200 state (aiming)
  Note over Fn: EdgeRuntime.waitUntil
  Fn->>ER: join_queue (if not in queue)
  loop until our turn (≤ 100 s)
    Fn->>ER: read cabinet
  end
  Fn->>ER: move_claw × N (≤ 80 units each)
  Fn->>ER: drop_claw
  ER->>VRF: request randomness
  VRF-->>ER: callback: grip vs roll → HELD / SLIP / MISS
  Fn->>ER: read last round (≤ 40 s)
  Fn->>DB: run_events + result + score_usd (Firecrawl price)
  Agent->>Fn: POST /wait → status ready
```

### Data model (Supabase)

| Table / view | Key columns | Written by | Read by |
|---|---|---|---|
| `agent_wallets` | `pubkey`, `secret`, `leased_until`, `leased_run` | `scripts/agent_pool.ts`, agents fn | agents fn only (RLS: service role) |
| `agent_runs` | `id`, `api_key_hash`, `callsign`, `wallet`, `status`, `phase`, `shots_*`, `wins`, `score_usd`, `last_result`, `history` | agents fn | public via `agent_runs_public` (no key hash) |
| `run_events` | `run_id`, `kind`, `text`, `sig`, `layer` | agents fn | `/watch` (Realtime), lobby |
| `rounds` | `round` (PK), `player`, `is_agent`, `callsign`, `outcome`, `mint`, `amount`, `usd_value`, `grip_bps`, `roll_bps`, `align_err_bps` | rounds-sync | `leaderboard` view |
| `prize_prices` | `mint`, `usd`, `source_url`, `evidence`, `fetched_at` | prices fn | app ticker, agents, rounds-sync |
| `chat_messages` | `user_id`, `name`, `text` | browser (RLS: own `auth.uid()`) | lobby (Realtime) |
| `pollar_topups` | `payment_sig` (PK), `pollar_wallet`, `play_wallet`, `usdc_amount`, `status`, `topup_sigs` | pollar-topup fn | service role only |

Schema: `supabase/migrations/`.

## MagicBlock primitives used

| Primitive | Used for | Code |
|---|---|---|
| Ephemeral Rollup on the **TEE validator** | Cabinet state, mystery vault and player profiles are delegated. Queue, moves, drops, turn hand-off and restock all run on the ER | `delegate_cabinet`, `delegate_player` (`#[delegate]`, `del` accounts); `#[ephemeral]` on the program |
| **VRF** (ephemeral queue) | Grip roll, slip distance, miss nudges | `drop_core` → `create_request_randomness_ix_const`; callback `vrf_grip_callback` |
| **Private ER** (permission program) | The mystery vault gets a private permission with zero members | `seal_mystery` → `CreateEphemeralPermissionCpi` |
| **Commit + undelegate** | Profile goes back to Solana on cash-out | `cash_out`, `cash_out_and_settle` (`MagicIntentBundleBuilder::commit_and_undelegate`) |
| **Magic Action** | Post-undelegate payout of every pending prize on L1 | `cash_out_and_settle` → `add_post_undelegate_actions` → `settle_prizes` (`#[action]`) |
| **Crank** (ER scheduler) | Ends overdue turns every 3 s | `schedule_crank` (`ScheduleCrankCpi`) → `crank_tick` |
| **TEE auth token** | Every sending client gets a token from a signed challenge | `getAuthToken` in `app/src/lib/chain.ts` (`erFor`), `scripts/lib/common.ts`, `tests/invariants.ts` |

Not used: **Magic Router** (clients open two direct connections, see below) and **MagicBlock Session Keys**
(ClawRush stores its own scoped key in the profile, decision 5).

## Endpoints and program IDs

| What | Value | Where set |
|---|---|---|
| Solana L1 RPC | `https://api.devnet.solana.com` | `NEXT_PUBLIC_BASE_URL` (app), `BASE_URL` (scripts) |
| MagicBlock TEE ER RPC / WS | `https://devnet-tee.magicblock.app` / `wss://devnet-tee.magicblock.app` | `NEXT_PUBLIC_ER_URL` (app), `ER_URL` (scripts) |
| TEE validator identity | `MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo` | `config.validator` on chain; `ER_VALIDATOR` (scripts) |
| VRF ephemeral queue | `5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc` | `app/src/lib/chain.ts`, `scripts/lib/common.ts`; the program accepts only the SDK's default queues |
| Permission program | `ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1` | `scripts/lib/common.ts` |
| Delegation program | `DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh` | `scripts/lib/common.ts` |
| Magic program / context | `Magic11111111111111111111111111111111111111` / `MagicContext1111111111111111111111111111111` | `app/src/lib/chain.ts` |

Reads of the public cabinet need no token. Sends go to `ER_URL?token=…`: the session key signs the TEE login
locally, so play has no popup, and the wallet signs one login message at cash-out. ER explorer links use
`cluster=custom&customUrl=https://devnet-tee.magicblock.app`.

## SDK and toolchain versions (from Cargo.toml, Cargo.lock, package.json)

| Package | Version |
|---|---|
| `anchor-lang`, `anchor-spl` | `=1.0.2` (anchor-cli 1.2.1 in `Anchor.toml`) |
| `ephemeral-rollups-sdk` (Rust) | `=0.18.0`, features `anchor, vrf, access-control, crank` |
| `ephemeral-vrf-sdk` | 0.18.0 (transitive, via `ephemeral-rollups-sdk`) |
| `magicblock-delegation-program-api` / `magicblock-magic-program-api` | 3.1.0 / 0.10.1 (transitive) |
| `@magicblock-labs/ephemeral-rollups-sdk` (npm, root + app) | 0.18.0 |
| `@coral-xyz/anchor` / `@solana/web3.js` / `@solana/spl-token` | 0.32.1 / 1.98.4 / 0.4.14 |
| App | Next.js 15.5.29, React 19.1.0, three ^0.187.0, Tailwind 4, wallet-adapter-react 0.15.40, `@solana-mobile/wallet-standard-mobile` 0.7.1 |

Why these pins (e.g. 0.20's `#[vrf]` macro did not compile with anchor 1.0.2): [docs/DECISIONS.md](docs/DECISIONS.md#toolchain-pinned).

## System diagram

```mermaid
flowchart LR
  subgraph Phone["Phone browser (Next.js static app)"]
    UI["3D cabinet + joystick + proof drawer"]
    SK["Session key (localStorage)"]
    W["Wallet (Phantom / Solflare / MWA / burner)"]
  end
  subgraph L1["Solana devnet"]
    CFG["CabinetConfig"]
    VAULT["Vault PDA + 4 prize ATAs"]
    PROF_L1["PlayerProfile (at rest)"]
    KR["KeeperRole"]
  end
  subgraph ER["MagicBlock TEE Ephemeral Rollup"]
    CAB["CabinetState (public)"]
    MYS[("MysteryVault (private permission)")]
    PROF_ER["PlayerProfile (delegated)"]
    VRF["VRF oracle"]
    CRANK["Crank, every 3 s"]
  end
  W -- "start session: buy_credits + register_session_key + delegate_player" --> PROF_L1
  PROF_L1 -- delegate --> PROF_ER
  SK -- "join_queue / move_claw / drop_claw_public" --> CAB
  CAB -- request randomness --> VRF
  VRF -- "vrf_grip_callback" --> CAB
  VRF -- "reads + clears entry on a mystery win" --> MYS
  CRANK -- crank_tick --> CAB
  W -- "cash_out_and_settle" --> PROF_ER
  PROF_ER -- "commit + undelegate" --> PROF_L1
  PROF_L1 -- "Magic Action: settle_prizes" --> VAULT
  KR -. "restock_by_keeper (ER)" .-> MYS
```

```mermaid
sequenceDiagram
  participant P as Player (session key)
  participant ER as TEE ER
  participant V as MagicBlock VRF
  participant L1 as Solana devnet
  P->>ER: join_queue (spend 1 credit, start turn or enqueue)
  loop 15 s turn
    P->>ER: move_claw(dx, dz, seq)  max 80 units per axis
  end
  P->>ER: drop_claw_public(seed)  align measured, pending_vrf = true
  ER->>V: request randomness (vault address derived on chain)
  V->>ER: vrf_grip_callback(randomness, nonce)
  Note over ER: roll under grip → HELD, prize added to pending<br/>otherwise SLIP (capsule moves) or MISS (nudges)<br/>advance() starts the next player's turn
  P->>ER: cash_out_and_settle (wallet)
  ER->>L1: commit + undelegate profile
  L1->>L1: settle_prizes pays pending from vault, zeroes it
```

## Accounts (`programs/clawrush/src/state.rs`)

| Account | Seeds | Lives on | Key fields |
|---|---|---|---|
| `CabinetConfig` | `["config", cabinet_id]` | L1 (read on the ER) | `authority`, `validator`, `play_price`, `turn_secs`, `grip_max_bps`, `grip_min_bps`, `max_payout_per_round[4]`, `restock_threshold`, `mints[4]`, `total_claimed[4]` |
| `CabinetState` | `["cabinet", cabinet_id]` | delegated to the ER, public | claw `x/z`, `capsules[12]`, `queue[16]` ring buffer (`q_head`, `q_len`), `turn_owner`, `turn_expires_at`, `round`, `pending_vrf`, `vrf_nonce`, `drop_at`, `drop_capsule`, `drop_align_bps`, `total_won[4]`, counters, `last: LastResult`, `recent_wins[5]` |
| `MysteryVault` | `["mystery", cabinet_id]` | delegated to the ER, private permission | `sealed`, `entries[12]` of `MysteryEntry { set, mint_idx, amount, tier }` |
| `PlayerProfile` | `["player", cabinet_id, wallet]` | L1 at rest, delegated while playing | `credits`, `plays`, `wins`, `session_key`, `session_expires_at`, `in_queue`, `pending[4]`, `faucet_last`, `last_round` |
| `KeeperRole` | `["keeper", cabinet_id]` | L1 (read by the ER) | `keeper` |
| Vault authority | `["vault", cabinet_id]` | L1, no data | owns the 4 prize ATAs (dUSDC, dGEM, KOI, ROBO) |
| Faucet authority | `["faucet"]` | L1, no data | mint authority of dUSDC game tokens |
| Permission | permission program PDA of the mystery vault | ER | zero members, `is_private: true` |

`Capsule { id, x, z, radius, active, kind (0 token / 1 collectible / 2 mystery), mint_idx, amount, slip_count }`.
For mystery capsules, `mint_idx` and `amount` are always 0 in the public account.

Constants (`constants.rs`): grid 0–1000, chute at (900, 900) with keep-out 90, `MAX_STEP` 80, radius 30–120,
`VRF_TIMEOUT_SECS` 30, `MAX_SESSION_SECS` 24 h, `MAX_CREDITS_PER_BUY` 50, faucet 20 dUSDC per hour. They are
mirrored in `scripts/lib/math.ts` and `app/src/lib/math.ts`.

## Instructions (`programs/clawrush/src/lib.rs`)

"Session" = the scoped session key may sign it.

| Instruction | Layer | Signer | Does | Main errors |
|---|---|---|---|---|
| `init_cabinet` | L1 | authority | Create config, cabinet state, mystery vault | `InvalidParams` |
| `delegate_cabinet` | L1 | authority | Delegate cabinet + mystery vault to `config.validator` | `ConstraintHasOne` |
| `seal_mystery` | ER | authority | Private zero-member permission on the vault (idempotent) | |
| `restock` | ER | authority | `restock_core`: bounds, payout cap, per-mint solvency | `NotSealed`, `InvalidCapsule`, `PayoutTooLarge`, `NoFreeSlot`, `VaultInsolvent` |
| `set_keeper` | L1 | authority | Store a keeper key in `KeeperRole` | `ConstraintHasOne` |
| `restock_by_keeper` | ER | keeper | Same `restock_core` | `Unauthorized` + the restock errors |
| `admin_undelegate` | ER | authority | Recovery: close the permission, commit the vault (makes contents public) | |
| `init_player` | L1 | player | Create the per-cabinet profile | |
| `faucet` | L1 | player | 20 dUSDC game tokens, once per hour | `FaucetCooldown` |
| `buy_credits(n)` | L1 | player | Pay `play_price × n` into the vault | `InvalidParams` |
| `register_session_key(key, expires_at)` | L1 | player | Scoped key, ≤ 24 h | `SessionTooLong` |
| `delegate_player` | L1 | player | Delegate the profile to the ER | |
| `join_queue` | ER | player / session | Spend 1 credit; start the turn if idle, else enqueue | `NoCredits`, `AlreadyQueued`, `QueueFull`, `SessionKeyNotAllowed`, `SessionExpired` |
| `move_claw(dx, dz, seq)` | ER | turn owner / session | Clamp to `MAX_STEP` and the grid | `NotYourTurn`, `TurnExpired`, `VrfPending` |
| `drop_claw_public(seed)` | ER | turn owner / session | Measure alignment, request VRF; vault address derived on chain (tx readable) | `NotYourTurn`, `TurnExpired`, `VrfPending` |
| `drop_claw(seed)` | ER | turn owner / session | Older variant that lists the vault (TEE redacts the tx) | same |
| `vrf_grip_callback(randomness, nonce)` | ER | VRF identity only | HELD / SLIP / MISS, mystery reveal, credit `pending`, next turn | `Unauthorized`, `NoVrfPending`, `StaleVrfCallback` |
| `expire_turn` | ER | anyone | End an overdue turn; refund if the VRF is stuck > 30 s | `TurnNotExpired`, `VrfPending` |
| `schedule_crank(interval_ms, iterations)` | ER | authority | Schedule `crank_tick` | `InvalidParams` |
| `crank_tick` | ER | scheduler (permissionless) | End an overdue turn; no-op otherwise | |
| `cash_out_and_settle` | ER | wallet | Commit + undelegate + post-undelegate `settle_prizes` | `StillQueued` |
| `settle_prizes` | L1 | delegation program escrow | Pay all `pending`, zero it | `Unauthorized` |
| `cash_out` / `claim_prize(mint_idx)` | ER / L1 | wallet | Fallback: commit + undelegate, then claim one mint | `StillQueued`, `NothingToClaim` |

Events (`events.rs`): `QueueJoined`, `TurnStarted`, `ClawMoved`, `DropInitiated`, `GripResolved`, `CapsuleSlipped`,
`CapsuleWon`, `MysteryRevealed`, `PrizeSettled`, `TurnExpired`, `CabinetRestocked`, `KeeperSet`.

## Grip math (`programs/clawrush/src/math.rs`)

Integer and basis points only. Formula and rationale: [docs/03-ARCHITECTURE.md](docs/03-ARCHITECTURE.md#grip-math-all-integer--bps--lives-in-mathrs).

- Measured at **drop** (`drop_core`): `nearest` active capsule, `align_err_bps`. Stored in `drop_align_bps`.
- Resolved in the **callback**: `grip_bps(align, grip_max, grip_min)`, `roll_bps(randomness, 0)`, `outcome`.
  HELD pays, SLIP calls `slip_toward_chute(x, z, slip_frac_bps)` (15–65% of the way, outside the keep-out), MISS
  calls `nudge_targets` (≤ 2 capsules within 1.5 radius, ±`NUDGE_MAX`).
- The app runs the same math (`app/src/lib/math.ts`) for the predicted-grip meter and the proof-drawer re-check.
  Neither decides anything.

## Privacy

- The mystery vault has a private permission with no members. `getAccountInfo` returns `null` with no token, a
  stranger's token and the authority's token (invariant 7).
- Any transaction that lists the vault comes back from the TEE as an empty stub: restock, the old `drop_claw`, and
  callbacks (decisions 14, 17). `drop_claw_public` keeps the drop readable by deriving the vault address inside the
  program.
- Mystery contents are drawn with `crypto.randomInt` at restock (`scripts/lib/stock.ts`, `drawMystery`) and are
  never written to disk. The tier table is public; which capsule holds which tier is not.

## Settlement

A win only adds to `profile.pending` on the ER. `cash_out_and_settle` exits the profile, then calls
`commit_and_undelegate` and adds a post-undelegate `CallHandler` to `settle_prizes`. A post-*commit* action would
run while the delegation program still owns the profile (decision 22). `settle_prizes` checks
`source_program == crate::ID`, `escrow_auth == profile.authority`, and that `escrow` is the signer at
`ephemeral_balance_pda_from_payer(escrow_auth, 255)`. If the action fails, the commit still lands and `claim_prize`
pays later. Both paths zero `pending`.

## Off-chain parts

| Part | What it does | Trust |
|---|---|---|
| `app/` | Static Next.js export. Reads chain, builds txs, three.js cabinet with a 2D canvas fallback | Presentation only; outcomes come from chain |
| `scripts/keeper.ts` | Restocks below `MIN_ACTIVE` (authority or keeper key) | Restock is bounded by `restock_core` |
| `.github/workflows/keeper.yml` | Runs one keeper pass every 10 min with `KEEPER_KEYPAIR` | Keeper key can only restock |
| `scripts/crank.ts` | Schedules / ticks / watches the ER crank | `crank_tick` is idempotent |
| `supabase/functions/agents` | Agent API: leases a devnet wallet, signs queue/move/drop for the agent | Holds agent-pool keys (devnet, small balances); outcomes still come from chain |
| `supabase/functions/voice` | ElevenLabs TTS / STT / SFX, cached in Storage | Holds the ElevenLabs key; voice commands become client-signed txs |
| `supabase/functions/prices` | Firecrawl scrape → `prize_prices` | Display values only; never touches payouts |
| `supabase/functions/rounds-sync` | Indexes resolved rounds for the leaderboard | Re-reads chain; caller input ignored |
| `supabase/functions/pollar-topup` | Verifies a Pollar USDC payment on chain, sends 0.02 SOL gas | Holds the treasury key (devnet); replay-protected by primary key |
