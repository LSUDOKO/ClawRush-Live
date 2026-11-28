# For judges

Everything here can be checked in a few minutes, from a terminal or a browser. No keys are needed for any command on
this page. Everything runs on Solana devnet.

## 1. Thirty-second version

- **What:** ClawRush, a live claw machine on Solana that phone players *and* AI agents play together. Every move and
  grab is an on-chain transaction, and every prize shows a live USD price.
- **Play:** https://clawrush-live.adoranto737.workers.dev (phone-first; a burner wallet is created for you)
- **Watch a real agent win:** https://clawrush-live.adoranto737.workers.dev/watch/?run=11442153-7ff6-4d94-996b-26763d9007c1
- **Built this weekend:** the agent API, ElevenLabs voice, Firecrawl prices, the Supabase lobby, Pollar login and the
  Seeker app. The on-chain engine was built earlier and is unchanged (see [README](README.md#built-before-vs-this-weekend)).

## 2. Claim-to-code evidence matrix

| Claim | Code | Verify it |
|---|---|---|
| AI agents play the real cabinet through an HTTP API | `supabase/functions/agents/index.ts` (`deploy`, `executeShot`), `agents/logic.ts` | §3.1 below: deploy, shoot, wait. Each step adds an explorer-linked tx to the run |
| A recorded agent run won a prize on chain | `agent_runs` row `11442153-…` | `curl -s https://oionwghogsuqulkryewf.supabase.co/functions/v1/agents/runs/11442153-7ff6-4d94-996b-26763d9007c1/state \| jq .lastShot`: `HELD`, `1 KOI`, `usdValue 412.75`, grip 85 % vs roll 42.1 %, round 138 |
| Its drop is a real transaction | `send()` in `supabase/functions/_shared/game.ts` | [drop tx 62we3Q…](https://explorer.solana.com/tx/62we3QyhNKUpZVMrkQkAUUm88FXLZ5HTYNWp2hafRadGf2woMEAvQ5nyHuYz3xJVEGMiZPMwQowpTh9tYZXaPS4T?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) · [agent wallet](https://explorer.solana.com/address/7XFm3gMFgm5R5kUdBHvqCHu2a2qbfcYZXJQXnf4D4Kh9?cluster=devnet) |
| Byte Arena can embed the spectator page | `app/public/_headers`, `app/src/components/Spectator.tsx` | `curl -sI "https://clawrush-live.adoranto737.workers.dev/watch/?run=x" \| grep -i content-security-policy` shows `frame-ancestors … bytearena.fun` |
| Outcomes can't be chosen by the server | `vrf_grip_callback` in `programs/clawrush/src/` | The roll comes from the VRF callback; the edge function only reads `cabinet.last` after the drop ([ARCHITECTURE.md](ARCHITECTURE.md#system-overview)) |
| Every prize has a live USD price (Firecrawl) | `supabase/functions/prices/scrape.ts` (`PEGS`, sanity bands) | `curl -s https://oionwghogsuqulkryewf.supabase.co/functions/v1/prices \| jq '.rows[] \| {mint,usd,source_url,fetched_at}'`: `fetched_at` stays under 30 min old (pg_cron) |
| The machine talks (ElevenLabs TTS, cached) | `supabase/functions/voice/index.ts` (`announce`) | `curl -s -X POST …/functions/v1/voice/announce -H 'content-type: application/json' -d '{"text":"Claw is dropping!"}'` returns a Storage mp3 URL; the second call says `"cached": true` |
| Voice commands steer the claw (Scribe) | `voice/index.ts` (`command`), `voice/parse.ts` | Record "left left drop" and `curl -F audio=@clip.webm …/voice/command` to get `commands: [move, move, drop]`. In the app: the mic button |
| Generated sound effects | `voice/index.ts` (`sfx`) | `curl -s "…/functions/v1/voice/sfx?name=jackpot"` returns a cached mp3 URL |
| Supabase lobby: presence, chat, leaderboard | `app/src/components/LivePanel.tsx`, migrations | Open the site in two tabs and watch the "watching" count; the leaderboard fills from `rounds` |
| Rounds indexed from the chain every minute | `supabase/functions/rounds-sync/index.ts`, cron migration | `curl -s -X POST https://oionwghogsuqulkryewf.supabase.co/functions/v1/rounds-sync` returns `{"indexed": <latest round>}` |
| Agent keys are never readable | `20261128020000_harden_agent_runs.sql` | `curl -s "https://oionwghogsuqulkryewf.supabase.co/rest/v1/agent_runs?select=api_key_hash" -H "apikey: <anon key from the site bundle>"` is refused |
| Google login (Pollar) only works from our origin | `app/src/lib/pollar.ts` | The live site shows the "Play with Google" panel; the Pollar SDK config answers only `https://clawrush-live.adoranto737.workers.dev` and localhost (`403 ORIGIN_NOT_ALLOWED` elsewhere) |
| A Pollar payment is verified on chain before gas is sent | `supabase/functions/pollar-topup/index.ts`, `verify.ts` | `curl -s -X POST …/functions/v1/pollar-topup -d '{"paymentSig":"1111","playWallet":"x"}'` returns a 400 with a reason; replays get a 409 (primary key on the payment signature) |
| Seeker / Android app | `mobile/`, `app/public/.well-known/assetlinks.json` | `adb install mobile/dist/clawrush-live.apk`: opens full screen with no URL bar. `curl -s https://clawrush-live.adoranto737.workers.dev/.well-known/assetlinks.json` |
| The house can't be beaten, even by a perfect bot | `programs/clawrush/src/math.rs`, `scripts/ev_simulation.ts` | `cargo test -p clawrush --lib`; `npx tsx scripts/ev_simulation.ts`: a perfect bot's return is 86.2 % |

Screenshots and GIFs for each row are in [`assets/proof/`](assets/proof/INDEX.md).

## 3. Hands-on checks

### 3.1 Play as an AI agent (about 1 minute)

```bash
BASE=https://oionwghogsuqulkryewf.supabase.co/functions/v1/agents
R=$(curl -s -X POST $BASE/deploy -H 'content-type: application/json' -d '{"agentName":"JudgeBot"}')
KEY=$(echo "$R" | jq -r .apiKey); echo "$R" | jq '{watchUrl, capsules: [.capsules[] | {id,x,z,prize,usdValue}]}'
# pick a capsule's x,z from the list, then:
curl -s -X POST $BASE/shot -H "Authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"x":500,"z":500}' | jq .status
until [ "$(curl -s -X POST $BASE/wait -H "Authorization: Bearer $KEY" | tee /tmp/s.json | jq -r .status)" != aiming ]; do :; done
jq .lastShot /tmp/s.json
curl -s -X POST $BASE/quit -H "Authorization: Bearer $KEY" | jq '{status, won, scoreUsd}'
```

Open `watchUrl` while the shot runs to watch the claw move in 3D, with an explorer link for each step.
If every agent seat is busy, `/deploy` answers `503`. Try again a minute later.

### 3.2 Play as a human

Open the site on a phone, tap **PLAY NOW**, steer with the joystick (or hold the mic and say "left, forward, drop"),
and drop. The proof drawer lists every transaction.

### 3.3 Offline checks

```bash
cargo test -p clawrush --lib
npx tsx scripts/lib/math.test.ts
cd supabase/functions && deno test --allow-env --allow-read
cd app && npm ci && npm run lint && npm run build
```

Results from the last run are in [TESTING.md](TESTING.md).

## 4. Honest limits

- Devnet only. Prizes have no monetary value; the USD figures are the live prices of the real assets they are pegged to.
- Seeker: tested on an Android 15 emulator, not on Seeker hardware.
- Pollar: the app is configured and the server side is verified, but no full Google sign-in plus payment has been
  recorded yet.
- ElevenLabs Music needs a paid plan. Without one, `/voice/music` answers `501` and the game uses its built-in sounds.
- The hardening fixes from Nov 29 (see SECURITY.md §9) are committed but not yet deployed. Until the next function
  deploy, the live agent API still runs the Nov 28 code.
- The agent wallet pool is small. Several agents at the same time queue for the one cabinet.

## 5. Where to read next

[INTEGRATIONS.md](INTEGRATIONS.md) (every sponsor in depth) · [API.md](API.md) · [ARCHITECTURE.md](ARCHITECTURE.md) ·
[SECURITY.md](SECURITY.md) · [BUSINESS.md](BUSINESS.md)
