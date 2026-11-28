# ElevenLabs in ClawRush Live

Track: **Best Solana app built with ElevenLabs** (Dev3pack Global Hackathon).

ElevenLabs gives the cabinet its voice, its sounds, its music, and a hands-free way to play.
Every call goes through one Supabase Edge Function (`supabase/functions/voice/index.ts`), so the API key
never reaches the browser. Generated audio is cached in the public Storage bucket `voice`, so each line,
effect and track is generated once and then served from the CDN.

| Feature | ElevenLabs API | Endpoint in our function | Cache |
|---|---|---|---|
| Arcade announcer ("Jackpot!", "Next player up!") | Text to Speech, `eleven_flash_v2_5` (low latency), premade voice "Adam" (`ELEVENLABS_VOICE_ID` overrides) | `POST /voice/announce {text, style?: "hype"\|"calm"}` → `{url}` | `voice/announce/<sha256(text, voice, model, style)>.mp3` |
| Voice controls ("left left", "right a lot", "drop") | Speech to Text, Scribe `scribe_v2` | `POST /voice/command` (multipart `audio`) → `{transcript, commands}` | none |
| Game sound effects: grab, win, slip, miss, coin, jackpot, drop | Sound Effects, `eleven_text_to_sound_v2` | `GET /voice/sfx?name=...` → `{url}` | `voice/sfx/<name>.mp3` |
| Background loop (~30 s, instrumental) | Music, `POST /v1/music` | `GET /voice/music` → `{url}` (501 with the reason if the plan lacks Music) | `voice/music/arcade.mp3` |

## Voice commands

Scribe transcribes the clip; a small deterministic parser (no LLM, unit-checked with
`deno run -A supabase/functions/voice/index.ts --selftest`) turns it into claw moves on the 1000 × 1000 floor:

- one step = 80 units; "a lot" / "far" = 3 steps; "a little" / "a bit" = half a step; "three times", "twice", digits multiply
- left = −x, right = +x, up / back = −z, down / forward = +z
- "drop", "grab (it)" = drop; anything after the drop is ignored

Every resulting move and drop is a real devnet transaction, the same as joystick input.

## Browser side

- `app/src/lib/voice.ts`: `announce()`, `playSfx()` (falls back to the WebAudio synth in `sound.ts`), `preloadSfx()`,
  `startMusic()` / `stopMusic()`, `recordCommand()` (MediaRecorder, max 4 s). All of it respects the mute toggle.
- `app/src/components/VoiceButton.tsx`: hold-to-talk mic button with a "heard: left left drop" chip.
- `app/public/_headers` allows `microphone=(self)`.

## Setup

```bash
npx supabase secrets set ELEVENLABS_API_KEY=your_key
# optional: a different announcer voice
npx supabase secrets set ELEVENLABS_VOICE_ID=voice_id
npx supabase functions deploy voice
```

Without the key, every endpoint returns a JSON error saying the key is missing, and the game falls back to
its synthesized sounds. Nothing is faked.
