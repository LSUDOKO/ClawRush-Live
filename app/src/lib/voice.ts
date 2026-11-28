// ElevenLabs audio for the cabinet: announcer TTS, generated SFX, background music and Scribe voice controls.
// All calls go through the `voice` edge function (the API key never reaches the browser).
// Every sound falls back to the WebAudio synth in sound.ts when ElevenLabs is unavailable.
import { fnHeaders, fnUrl, supabaseReady } from "./supabase";
import { isMuted, sfx } from "./sound";

export type SfxName = "grab" | "win" | "slip" | "miss" | "coin" | "jackpot" | "drop";
export type VoiceCommand = { type: "move"; dx: number; dz: number } | { type: "drop" };

const SYNTH: Record<SfxName, () => void> = {
  grab: sfx.clink, win: sfx.win, slip: sfx.slip, miss: sfx.miss, coin: sfx.coin, jackpot: sfx.win, drop: sfx.servo,
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!supabaseReady) throw new Error("Voice is unavailable: Supabase is not configured.");
  const r = await fetch(`${fnUrl}/voice${path}`, { ...init, headers: { ...fnHeaders(), ...(init.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error ?? `Voice request failed (HTTP ${r.status})`);
  return j as T;
}

// ───────────── announcer ─────────────
let announcer: HTMLAudioElement | null = null;
/** Speak a line in the arcade announcer voice (≤200 chars). Silently skipped when muted or unconfigured. */
export async function announce(text: string, style: "hype" | "calm" = "hype"): Promise<void> {
  if (isMuted() || !supabaseReady || !text.trim()) return;
  try {
    const { url } = await call<{ url: string }>("/announce", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text.slice(0, 200), style }),
    });
    if (isMuted()) return;
    announcer ??= new Audio();
    announcer.src = url;
    await announcer.play();
  } catch (e) {
    console.warn("announcer:", e);
  }
}

// ───────────── sound effects ─────────────
const sfxUrls = new Map<SfxName, string>();
const sfxPending = new Map<SfxName, Promise<void>>();
const sfxFailed = new Set<SfxName>();
function loadSfx(name: SfxName) {
  if (!supabaseReady || sfxUrls.has(name) || sfxFailed.has(name)) return Promise.resolve();
  let p = sfxPending.get(name);
  if (!p) {
    p = call<{ url: string }>(`/sfx?name=${name}`)
      .then(({ url }) => { sfxUrls.set(name, url); new Audio(url).preload = "auto"; })
      .catch((e) => { sfxFailed.add(name); console.warn(`sfx ${name}:`, e); })
      .finally(() => sfxPending.delete(name));
    sfxPending.set(name, p);
  }
  return p;
}
/** Warm the ElevenLabs SFX cache so the first plays use the real files. */
export function preloadSfx(names: SfxName[] = Object.keys(SYNTH) as SfxName[]) {
  return Promise.all(names.map(loadSfx));
}
/** Play an ElevenLabs-generated effect; uses the synth until the file is ready, or if it can't be fetched. */
export function playSfx(name: SfxName) {
  if (isMuted()) return;
  const url = sfxUrls.get(name);
  if (!url) { SYNTH[name](); void loadSfx(name); return; }
  const a = new Audio(url);
  a.play().catch(() => SYNTH[name]());
}

// ───────────── music ─────────────
let musicEl: HTMLAudioElement | null = null;
/** Loop the ElevenLabs-composed arcade track. Rejects with the server's reason (e.g. plan lacks Music). */
export async function startMusic(volume = 0.25): Promise<void> {
  if (isMuted()) return;
  if (!musicEl) {
    const { url } = await call<{ url: string }>("/music");
    musicEl = new Audio(url);
    musicEl.loop = true;
  }
  musicEl.volume = volume;
  if (!isMuted()) await musicEl.play();
}
export function stopMusic() {
  musicEl?.pause();
}

// ───────────── push-to-talk ─────────────
const MAX_MS = 4000;
function pickMime() {
  const opts = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  return typeof MediaRecorder !== "undefined" ? opts.find((m) => MediaRecorder.isTypeSupported(m)) ?? "" : "";
}
/**
 * Record up to 4 s from the mic, transcribe with ElevenLabs Scribe and parse into claw commands.
 * Abort `signal` (e.g. on pointer up) to stop early; the clip recorded so far is still sent.
 */
export async function recordCommand(signal?: AbortSignal): Promise<{ transcript: string; commands: VoiceCommand[] }> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("This browser can't record audio.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((res) => { rec.onstop = () => res(); });
  const stop = () => { if (rec.state !== "inactive") rec.stop(); };
  const timer = setTimeout(stop, MAX_MS);
  if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, { once: true });
  rec.start();
  if (signal?.aborted) stop();
  await done;
  clearTimeout(timer);
  stream.getTracks().forEach((t) => t.stop());
  const type = rec.mimeType || mime || "audio/webm";
  const blob = new Blob(chunks, { type });
  if (blob.size < 1000) throw new Error("Didn't catch that; hold the mic and speak.");
  const ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";
  const fd = new FormData();
  fd.append("audio", blob, `command.${ext}`);
  return call("/command", { method: "POST", body: fd });
}
