// ClawRush Live x ElevenLabs. The API key stays here; the browser only ever gets public Storage URLs.
//
//   POST /voice/announce {text, style?}  → arcade-announcer TTS (Flash v2.5), cached as voice/announce/<sha256>.mp3 → {url}
//   POST /voice/command  (multipart audio) → Scribe speech-to-text + deterministic parser → {transcript, commands}
//   GET  /voice/sfx?name=grab|win|slip|miss|coin|jackpot|drop → Sound Effects API, generated once → {url}
//   GET  /voice/music                    → Music API, ~30 s instrumental arcade loop, generated once → {url}
import { cors, db, json, sha256 } from "../_shared/supa.ts";
import { parseCommands } from "./parse.ts";

const API = "https://api.elevenlabs.io/v1";
const BUCKET = "voice";
// "Adam", an ElevenLabs premade voice: deep, punchy, works as a game-show announcer. Override with ELEVENLABS_VOICE_ID.
const VOICE_ID = Deno.env.get("ELEVENLABS_VOICE_ID") || "pNInz6obpgDQGcFmaJgB";
const TTS_MODEL = "eleven_flash_v2_5";
const STT_MODEL = "scribe_v2";
const MAX_TEXT = 200;

// Per-style voice settings. Lower stability = more expressive delivery.
const STYLES: Record<string, { stability: number; similarity_boost: number; style: number; use_speaker_boost: boolean }> = {
  hype: { stability: 0.3, similarity_boost: 0.8, style: 0.7, use_speaker_boost: true },
  calm: { stability: 0.6, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true },
};

const SFX: Record<string, { text: string; duration_seconds: number }> = {
  grab: { text: "Arcade claw machine claw closing with a mechanical clamp and servo whine, short and crisp", duration_seconds: 1.2 },
  win: { text: "Arcade prize win fanfare, bright 8-bit chiptune jingle with bells and a cheering crowd", duration_seconds: 2.5 },
  slip: { text: "Cartoon slip, plush toy sliding out of a claw and thudding back onto a pile, comedic descending whistle", duration_seconds: 1.5 },
  miss: { text: "Arcade game miss, sad descending buzzer, retro 8-bit wah wah", duration_seconds: 1.2 },
  coin: { text: "Single arcade coin inserted into a machine slot, metallic clink and a bright chime", duration_seconds: 0.8 },
  jackpot: { text: "Casino arcade jackpot, slot machine bells ringing, coins pouring, triumphant synth fanfare", duration_seconds: 4 },
  drop: { text: "Claw machine claw dropping down on a cable, quick motorized whirr descending", duration_seconds: 1.2 },
};

const MUSIC_PATH = "music/arcade.mp3";
const MUSIC_PROMPT =
  "Upbeat retro arcade background loop, 8-bit chiptune melody over a punchy electronic beat, 130 BPM, playful and " +
  "energetic, claw machine game lobby vibe, instrumental, seamless loop";

const KEY = () => Deno.env.get("ELEVENLABS_API_KEY") ?? "";

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function publicUrl(path: string) {
  return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
async function cached(path: string): Promise<string | null> {
  const url = publicUrl(path);
  // A failed probe counts as a miss; the upload after generation reports Storage errors in words.
  const r = await fetch(url, { method: "HEAD" }).catch(() => null);
  return r?.ok ? url : null;
}
async function store(path: string, bytes: Uint8Array) {
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "audio/mpeg", upsert: true, cacheControl: "31536000" });
  if (error) throw new HttpError(500, `Could not save audio to Storage (${path}): ${error.message}`);
  return publicUrl(path);
}

/** Calls ElevenLabs and returns the raw response; throws a readable error on failure. */
async function eleven(path: string, init: RequestInit, what: string): Promise<Response> {
  const key = KEY();
  if (!key) throw new HttpError(503, "ElevenLabs is not configured: set the ELEVENLABS_API_KEY secret on this function.");
  const r = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), "xi-api-key": key } });
  if (r.ok) return r;
  const body = await r.text();
  let detail = body.slice(0, 300);
  try {
    const j = JSON.parse(body);
    detail = j?.detail?.message ?? (typeof j?.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j));
  } catch { /* not json */ }
  throw new HttpError(r.status === 401 ? 502 : r.status, `ElevenLabs ${what} failed (HTTP ${r.status}): ${detail}`);
}
const bytesOf = async (r: Response) => new Uint8Array(await r.arrayBuffer());

// ───────────── announce ─────────────
async function announce(req: Request) {
  const body = await req.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) throw new HttpError(400, "Send JSON {text} with the line to announce.");
  if (text.length > MAX_TEXT) throw new HttpError(400, `Announcer text is limited to ${MAX_TEXT} characters (got ${text.length}).`);
  const style = typeof body?.style === "string" && STYLES[body.style] ? body.style : "hype";
  const path = `announce/${await sha256(`${text}|${VOICE_ID}|${TTS_MODEL}|${style}`)}.mp3`;
  const hit = await cached(path);
  if (hit) return json({ url: hit, cached: true });
  const r = await eleven(`/text-to-speech/${VOICE_ID}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: TTS_MODEL, voice_settings: STYLES[style] }),
  }, "text-to-speech");
  return json({ url: await store(path, await bytesOf(r)), cached: false });
}

// ───────────── voice command ─────────────
const MAX_AUDIO = 2_000_000;
async function command(req: Request) {
  // Refuse oversized uploads before buffering the body.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_AUDIO + 64_000) throw new HttpError(413, "Voice clip is too large; keep it under 4 seconds.");
  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof File) || audio.size === 0) throw new HttpError(400, "Send multipart/form-data with an 'audio' file (webm/ogg from MediaRecorder).");
  if (audio.size > MAX_AUDIO) throw new HttpError(413, "Voice clip is too large; keep it under 4 seconds.");
  const fd = new FormData();
  fd.append("model_id", STT_MODEL);
  fd.append("file", audio, audio.name || "command.webm");
  fd.append("language_code", "en");
  fd.append("tag_audio_events", "false");
  const r = await eleven("/speech-to-text", { method: "POST", body: fd }, "speech-to-text");
  const j = await r.json();
  const transcript = String(j?.text ?? j?.transcripts?.map((t: { text: string }) => t.text).join(" ") ?? "").trim();
  return json({ transcript, commands: parseCommands(transcript) });
}

// ───────────── sfx / music ─────────────
async function sfx(url: URL) {
  const name = url.searchParams.get("name") ?? "";
  const spec = SFX[name];
  if (!spec) throw new HttpError(400, `Unknown sound '${name}'. Use one of: ${Object.keys(SFX).join(", ")}.`);
  const path = `sfx/${name}.mp3`;
  const hit = await cached(path);
  if (hit) return json({ url: hit, cached: true });
  const r = await eleven("/sound-generation?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...spec, prompt_influence: 0.5, model_id: "eleven_text_to_sound_v2" }),
  }, "sound effects");
  return json({ url: await store(path, await bytesOf(r)), cached: false });
}

async function music() {
  const hit = await cached(MUSIC_PATH);
  if (hit) return json({ url: hit, cached: true });
  let r: Response;
  try {
    r = await eleven("/music", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: MUSIC_PROMPT, music_length_ms: 30_000, force_instrumental: true }),
    }, "music");
  } catch (e) {
    // Music is gated by plan; say so instead of failing like a bug. Everything else keeps working.
    if (e instanceof HttpError && (e.status === 402 || e.status === 403)) {
      throw new HttpError(501, `Background music is unavailable on this ElevenLabs plan. ${e.message}`);
    }
    throw e;
  }
  return json({ url: await store(MUSIC_PATH, await bytesOf(r)), cached: false });
}

// ───────────── router ─────────────
async function handle(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/voice/, "") || "/";
  try {
    if (req.method === "POST" && path === "/announce") return await announce(req);
    if (req.method === "POST" && path === "/command") return await command(req);
    if (req.method === "GET" && path === "/sfx") return await sfx(url);
    if (req.method === "GET" && path === "/music") return await music();
    return json({ error: `No route ${req.method} /voice${path}. Routes: POST /voice/announce, POST /voice/command, GET /voice/sfx?name=..., GET /voice/music.` }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error("voice error", e);
    return json({ error: `Voice service error: ${e instanceof Error ? e.message : String(e)}` }, 500);
  }
}

Deno.serve(handle);
