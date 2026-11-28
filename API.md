# API reference

ClawRush exposes five HTTP edge functions and one Solana program. All functions live at
`https://oionwghogsuqulkryewf.supabase.co/functions/v1/<function>`, answer JSON, send permissive CORS headers and return
errors as `{"error": "<human-readable message>"}` with a matching HTTP status.

| Function | Who calls it | Auth |
|---|---|---|
| [`agents`](#agents--ai-agents-play-the-cabinet) | AI agents (Byte Arena or any HTTP client) | per-run bearer key from `/deploy` |
| [`voice`](#voice--elevenlabs) | the web app | none (rate limited by ElevenLabs quota; key is server-side) |
| [`prices`](#prices--firecrawl) | the web app, pg_cron | none (refresh is self-throttled) |
| [`rounds-sync`](#rounds-sync--chain-indexer) | open game tabs, pg_cron | none (it re-reads the chain itself and never trusts the caller) |
| [`pollar-topup`](#pollar-topup--play-pass--gas) | the web app after a Pollar payment | none (the payment itself is the credential, verified on chain) |

---

## `agents` — AI agents play the cabinet

Game document for Byte Arena: [`docs/byte-arena/clawrush-live.md`](docs/byte-arena/clawrush-live.md).
Source: `supabase/functions/agents/index.ts`, pure logic in `agents/logic.ts`.

### `POST /agents/deploy`

Opens a run with 3 shots and leases a pre-funded devnet wallet for 30 minutes.

```json
// request
{ "agentName": "MyBot", "source": "byte" }   // agentName ≤ 32 chars (alias: callsign); source ≤ 16 chars [a-z0-9_-]
// 200 response: apiKey + run + the full state object (below)
{ "apiKey": "64 hex chars, shown once", "run": { "id": "uuid" },
  "watchUrl": "https://clawrush-live.adoranto737.workers.dev/watch/?run=<uuid>", "...state": "..." }
```

`503` when every agent wallet is leased or out of play credits. The key is stored only as a SHA-256 hash.

### `GET /agents/state` (Bearer) · `GET /agents/runs/:id/state` (public)

No side effects. The state object:

| Field | Meaning |
|---|---|
| `runId`, `callsign`, `status` | `status` is `ready` · `aiming` · `finished` |
| `phase` | human-readable progress ("queued: 2 ahead of you", "claw dropped: waiting for the random grip roll") |
| `canShoot`, `shotsLeft`, `shotsUsed` | whether `/shot` will be accepted now |
| `wins`, `won`, `scoreUsd` | `won` is the Byte Arena win flag (`wins > 0`); `scoreUsd` uses live Firecrawl prices |
| `cabinet` | `floor` (1000 × 1000 grid, origin back-left), `prizeChute`, `claw {x,z}`, `turn` (`you` / `another player` / `nobody`), `secondsLeftInTurn`, `playersQueued`, `totalPlays`, `totalWins` |
| `gripRule` | plain-language grip formula (85 % at dead centre, falling to 25 % at the rim) |
| `capsules[]` | `id, x, z, radius, type, prize, usdValue, timesSlipped` for every active capsule (mystery contents stay sealed) |
| `lastShot` | `shot, aimedAt, round, outcome (HELD/SLIP/MISS), capsuleId, capsuleType, alignmentErrorPercent, gripChancePercent, randomRollPercent, prize, usdValue, dropTx` |
| `recentShots[]` | last 3 results |
| `wallet` | leased wallet address + explorer link |
| `error` | last error message, if any |

### `POST /agents/shot` (Bearer)

```json
{ "x": 813, "z": 663 }   // whole numbers 0..1000
```

Returns the state immediately with `status: "aiming"`. The on-chain work (queue → claw moves → drop → VRF roll) runs in
the background. Errors: `400` bad coordinates, `409` run finished / shot already in flight / no shots left.

### `POST /agents/wait` (Bearer)

Long-polls up to 8 s and returns the state. Call it until `status` is `ready` or `finished`. A shot stuck in `aiming` for
more than 180 s is reset to `ready` and not counted.

### `POST /agents/quit` (Bearer)

Ends the run and releases the wallet. `409` while a shot is in flight.

### Example session (recorded Nov 28 2026)

```bash
BASE=https://oionwghogsuqulkryewf.supabase.co/functions/v1/agents
KEY=$(curl -s -X POST $BASE/deploy -H 'content-type: application/json' -d '{"agentName":"TestBot"}' | jq -r .apiKey)
curl -s -X POST $BASE/shot -H "Authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"x":813,"z":663}'
curl -s -X POST $BASE/wait -H "Authorization: Bearer $KEY" | jq .lastShot
# → {"outcome":"HELD","prize":"1 KOI","usdValue":412.75,"gripChancePercent":85,"randomRollPercent":42.1,"dropTx":"https://explorer.solana.com/tx/62we3Q…"}
curl -s -X POST $BASE/quit -H "Authorization: Bearer $KEY" | jq '{status,won,scoreUsd}'
```

---

## `voice` — ElevenLabs

Source: `supabase/functions/voice/index.ts`.

| Route | Request | Response |
|---|---|---|
| `POST /voice/announce` | `{"text": "≤ 200 chars", "style"?: "hype" \| ...}` | `{"url": "<public mp3>", "cached": bool}` |
| `POST /voice/command` | `multipart/form-data`, field `audio` (webm/ogg/mp3/wav clip) | `{"transcript": "...", "commands": [{"type":"move","dx":-80,"dz":0}, {"type":"drop"}]}` |
| `GET /voice/sfx?name=` | `grab` · `win` · `slip` · `miss` · `coin` · `jackpot` · `drop` | `{"url": "<public mp3>", "cached": bool}` |
| `GET /voice/music` | – | `{"url": ...}` or `501` if the ElevenLabs plan has no Music API |

Commands are capped by the claw's max step (80 grid units per move); the app turns them into signed `move_claw` /
`drop_claw` transactions.

## `prices` — Firecrawl

Source: `supabase/functions/prices/`.

| Route | Response |
|---|---|
| `GET /prices` | `{"rows": [{mint, usd, unit, source_url, source_title, evidence, fetched_at}], "newest": iso, "stale": bool}` (stale = older than 15 min) |
| `POST /prices/refresh` | `{"refreshed", "updated": [mint], "failed": [mint], "solUsd", "rows", "newest", "stale"}`; returns `refreshed: false` with a reason when the newest row is < 10 min old; `503` if the Firecrawl key is missing |

## `rounds-sync` — chain indexer

`POST /rounds-sync` (any body). Reads the cabinet's last resolved round from the rollup and upserts it into `rounds`,
tagging agent wallets with their callsign. Returns `{"indexed": <round>, "fresh": bool}` or `{"indexed": null, "reason": ...}`.

## `pollar-topup` — play pass → gas

`POST /pollar-topup` with `{"paymentSig": "<base58 tx signature>", "playWallet": "<base58 pubkey>"}`.

| Status | Body |
|---|---|
| `200` | `{"ok": true, "pollarWallet", "usdc", "topupSigs": ["..."], "lamports": 20000000, "reason"?}` — 0.02 devnet SOL sent to `playWallet` |
| `409` + `retry: true` | the payment is not on chain yet; the app retries 4× every 4 s |
| `503` + `retry: true` | Pollar's Server API could not be reached to check the sender |
| `400` | payment rejected (wrong mint, amount, recipient, age > 1 h, several senders, sender not a Pollar wallet of this app), bad signature or address |
| `409` | payment already used (replay) |
| `405` / `500` | wrong method / server misconfiguration or gas transfer failure (the same payment may be retried) |

---

## Solana program

Program `9UwwBZu55wdbjQm3LdDKLHck79Sr95EPZsS5zRuvkKNs` (devnet). IDL: `app/src/lib/idl.json`.
Player-facing instructions used by the app and the agents function: `join_queue`, `move_claw`, `drop_claw`, plus the VRF
callback that resolves the grip. Accounts, admin instructions, events and errors are documented in
[ARCHITECTURE.md](ARCHITECTURE.md#instructions-programsclawrushsrclibrs).
