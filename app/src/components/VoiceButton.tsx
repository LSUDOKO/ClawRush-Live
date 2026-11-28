"use client";
// Hold-to-talk mic: ElevenLabs Scribe turns "left left drop" into claw commands.
import { useRef, useState } from "react";
import { recordCommand, type VoiceCommand } from "@/lib/voice";

function chip(cmds: VoiceCommand[]) {
  return cmds.map((c) => {
    if (c.type === "drop") return "drop";
    const dir = c.dx < 0 ? "left" : c.dx > 0 ? "right" : c.dz < 0 ? "up" : "down";
    const steps = Math.abs(c.dx || c.dz) / 80;
    return steps === 1 ? dir : `${dir}×${steps}`;
  }).join(" ");
}

export default function VoiceButton({ onCommands, disabled }: { onCommands: (cmds: VoiceCommand[]) => void; disabled?: boolean }) {
  const [state, setState] = useState<"idle" | "listening" | "thinking">("idle");
  const [heard, setHeard] = useState<{ transcript: string; chip: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  async function start(e: React.PointerEvent<HTMLButtonElement>) {
    if (disabled || state !== "idle") return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const ac = new AbortController();
    abort.current = ac;
    setState("listening"); setError(null);
    try {
      const pending = recordCommand(ac.signal);
      const { transcript, commands } = await pending;
      setHeard({ transcript, chip: commands.length ? chip(commands) : "no moves" });
      if (commands.length) onCommands(commands);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      abort.current = null;
      setState("idle");
    }
  }
  const stop = () => { if (abort.current && !abort.current.signal.aborted) { abort.current.abort(); setState("thinking"); } };

  const label = state === "listening" ? "Listening…" : state === "thinking" ? "Hearing…" : "Hold to talk";
  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <button
        type="button"
        aria-label="Hold to give voice commands"
        aria-pressed={state === "listening"}
        disabled={disabled}
        onPointerDown={start}
        onPointerUp={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        style={{ touchAction: "none", WebkitTouchCallout: "none" }}
        className={`flex h-14 w-14 items-center justify-center rounded-full border-2 text-white transition
          ${state === "listening" ? "scale-110 border-rose-300 bg-rose-500 shadow-[0_0_24px_rgba(244,63,94,0.7)] animate-pulse" : "border-white/30 bg-white/10"}
          ${state === "thinking" ? "opacity-70" : ""} disabled:opacity-40`}
      >
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      </button>
      <span className="text-[11px] uppercase tracking-wider text-white/60">{label}</span>
      {heard && !error && (
        <span className="max-w-[16rem] truncate rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-white/90" title={heard.transcript}>
          heard: {heard.chip}
        </span>
      )}
      {heard?.transcript && !error && <span className="max-w-[16rem] truncate text-[11px] text-white/50">“{heard.transcript}”</span>}
      {error && <span role="alert" className="max-w-[16rem] text-center text-[11px] text-rose-300">{error}</span>}
    </div>
  );
}
