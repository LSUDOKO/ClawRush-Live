# Proof assets

Every file below was captured from the live deployment on 2026-11-29 (IST; 2026-11-28 ~20:30–21:20 UTC).
Nothing is mocked. API keys, tokens and the agent apiKey are removed from every image and JSON file.

## Seeker / Android (emulator-5554, Android 15, TWA package `xyz.clawrush.live`)

Captured with `adb exec-out screencap` and `adb shell screenrecord`. GIFs made with ffmpeg palettegen/paletteuse.

| File | What it shows |
|---|---|
| `seeker-title.png` | App launched from the home screen in full-screen TWA mode (no URL bar): title, 6 capsules / 107 plays / 59 prizes. |
| `seeker-onboarding.png` | Onboarding card "One claw, every player" over the live cabinet. |
| `seeker-howto-firecrawl-ticker.png` | Onboarding step 3 ("Skill × VRF"), with the Firecrawl price ticker behind it (dUSDC $1.00, dGEM $0.0043 = 1 PENGU, "via Firecrawl"). |
| `seeker-game-cabinet.png` | Game screen: Firecrawl USD ticker, 3D cabinet with capsule labels, FRONT/SIDE/ORBIT views. |
| `seeker-connect-pollar-lobby.png` | Mobile Wallet Adapter, devnet burner wallet, "Play with Google (Pollar)", Supabase lobby tabs (chat / leaderboard / AI agents), "1 watching" presence, Live Proof drawer. |
| `supabase-leaderboard-phone.png` | Leaderboard tab on the phone: an AI agent row (`AI` badge) at $412.75 and a human row. |
| `seeker-launch.gif` | Cold launch from the home screen, sped up 4×: "Running in Chrome" hint, loading screen, title, then PLAY NOW and onboarding. |
| `seeker-live-agent-tab.gif` | The phone's AI-agents tab updating live while ProofBot played (Supabase Realtime): "ProofBot ready: pick a capsule · 1/3 · $0.90 · watch". |

## Byte Arena agent API

| File | What it shows |
|---|---|
| `byte-agent-spectator.gif` | `/watch/?run=e3012d08-…` spectator page during the ProofBot run: deploy, queue, aim at (806,760), drop, VRF grip roll, WON 0.9 dUSDC. Each event row links to a devnet tx. Recorded with Playwright screenshots at 2.5 fps, played at 4 fps. |
| `byte-agent-spectator-result.png` | Final frame: ProofBot 1/3 shots, 1 win, $0.90. |
| `byte-spectator-agent-win.png` | Earlier TestBot run (11442153-…): 1 win, $412.75. Its feed still shows an old ERROR line ("bs58.encode is not a function") from before that bug was fixed. |
| `json/proof_deploy.json` | `POST /functions/v1/agents/deploy` `{"agentName":"ProofBot","source":"proof"}`. `apiKey` replaced with `<redacted>`. |
| `json/proof_shot.json` | `POST /agents/shot` at the highest-USD capsule (id 43, 0.9 dUSDC). |
| `json/proof_wait.json` | `POST /agents/wait`: outcome HELD, grip 85%, roll 61.7%, drop tx on the MagicBlock ER. |
| `json/proof_quit.json` | `POST /agents/quit`: status finished, scoreUsd 0.9. |

## Integration cards (1200×675, rendered with headless Chrome from real responses)

| File | Endpoint(s) called | Raw response |
|---|---|---|
| `card-firecrawl.png` | `GET /functions/v1/prices` | `json/prices.json` |
| `card-elevenlabs.png` | ElevenLabs TTS (to make the spoken input), `POST /voice/command`, `POST /voice/announce`, `GET /voice/sfx?name=win` | `json/command.json`, `json/announce.json`, `json/sfx.json` |
| `card-supabase.png` | Supabase MCP `list_edge_functions`, `execute_sql` (cron.job, row counts, realtime publication), `POST /auth/v1/signup` | `json/anon.json` |
| `card-pollar.png` | `GET sdk.api.pollar.xyz/v3/applications/config` from the allowed origin (200) and from another origin (403), Pollar MCP `check_application_readiness` | `json/pollar_config_allowed_origin.json`, `json/pollar_config_other_origin.json`, `json/ready.json` |

## Caveat

After Chrome was force-stopped on the emulator, one relaunch opened as a Custom Tab with a URL bar instead of full-screen TWA.
Digital Asset Links check out (the site's `assetlinks.json` fingerprint matches the APK and Google's DAL API returns the statement),
and a later clean launch was full-screen again. The screenshots above come from full-screen launches.
