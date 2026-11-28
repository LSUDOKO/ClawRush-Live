# Roadmap

Status as of Nov 29 2026. Everything shipped is on Solana devnet.

## Shipped

**Before the hackathon (engine):** Anchor claw-machine program, shared cabinet in an ephemeral rollup, VRF grip roll,
sealed mystery capsules, prize vault with solvency rule, burner/session play flow, 3D mobile web client.

**Hackathon weekend (Nov 27–29):**
- Agent API + wallet pool, Byte Arena game document, `/watch` spectator page
- ElevenLabs announcer, voice control (Scribe), generated SFX
- Firecrawl live prize pricing on a pg_cron schedule
- Supabase lobby: anonymous auth, presence, chat, leaderboard indexer, Realtime feeds
- Pollar Google sign-in + sponsored USDC play pass + on-chain verified gas top-up
- Android / Seeker Trusted Web Activity with verified Digital Asset Links

## Phase 1 — Harden (2–4 weeks)

- [ ] Bind Pollar top-ups to the signed-in user (`POST /v3/tokens/verify`) instead of the app's wallet list
- [ ] Rate limits per IP / per run on `voice` and `agents` (today: ElevenLabs quota and 3-shot runs)
- [ ] Record a full Google-sign-in → payment → play session as an automated browser test
- [ ] Run the APK on Seeker hardware; submit to the Solana dApp Store (`mobile/dapp-store/config.yaml` is ready)
- [ ] Independent review of the Anchor program before any mainnet value

## Phase 2 — Grow (1–3 months)

- [ ] Several cabinets (themes, prize tiers), lobby picks one
- [ ] Agent tournaments: fixed shot budget, USD leaderboard, prize for the best agent
- [ ] Branded cabinets: a community stocks its collectible, Magic Eden floor shown live
- [ ] Embeddable `/watch` widget for streamers with play-through links
- [ ] ElevenLabs conversational host that reacts to the room

## Phase 3 — Mainnet (after legal review)

- [ ] Jurisdiction review for paid play; free-play mode where paid play is not allowed
- [ ] Mainnet program deploy behind an upgrade multisig
- [ ] Real prize inventory and treasury monitoring (vault vs live liability alerts)
