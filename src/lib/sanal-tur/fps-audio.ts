"use client";

export type FpsSoundKind =
  | "pick"
  | "place"
  | "rotate"
  | "delete"
  | "copy"
  | "invalid"
  | "undo"
  | "tool";

const MUTE_KEY = "selvi.fps.muted.v1";

let audioCtx: AudioContext | null = null;
let mutedCache: boolean | null = null;

export function isFpsSoundMuted(): boolean {
  if (mutedCache !== null) return mutedCache;
  if (typeof window === "undefined") return false;
  try {
    mutedCache = window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    mutedCache = false;
  }
  return mutedCache;
}

export function setFpsSoundMuted(muted: boolean): void {
  mutedCache = muted;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // ignore
  }
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined" || isFpsSoundMuted()) return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    f0: number;
    f1: number;
    dur: number;
    gain: number;
    delay?: number;
  },
) {
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.f0, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.f1), t0 + opts.dur);

  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(opts.gain, t0 + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);

  osc.connect(env);
  env.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + opts.dur + 0.01);
}

/**
 * Subtle procedural Web Audio tactile feedback for House Flipper-style furniture actions.
 * Zero external audio assets; silent no-op if muted or AudioContext is unavailable.
 */
export function playFpsSound(kind: FpsSoundKind): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    switch (kind) {
      case "pick":
        tone(ctx, { type: "triangle", f0: 170, f1: 290, dur: 0.055, gain: 0.08 });
        break;
      case "place":
        // Warm wooden thud + subtle settle click
        tone(ctx, { type: "sine", f0: 155, f1: 68, dur: 0.085, gain: 0.14 });
        tone(ctx, { type: "triangle", f0: 320, f1: 180, dur: 0.035, gain: 0.045, delay: 0.01 });
        break;
      case "rotate":
        tone(ctx, { type: "triangle", f0: 540, f1: 420, dur: 0.028, gain: 0.055 });
        break;
      case "copy":
        tone(ctx, { type: "sine", f0: 260, f1: 410, dur: 0.055, gain: 0.065 });
        tone(ctx, { type: "sine", f0: 390, f1: 540, dur: 0.055, gain: 0.055, delay: 0.045 });
        break;
      case "delete":
        tone(ctx, { type: "triangle", f0: 250, f1: 95, dur: 0.075, gain: 0.095 });
        break;
      case "invalid":
        tone(ctx, { type: "sine", f0: 130, f1: 95, dur: 0.045, gain: 0.085 });
        tone(ctx, { type: "sine", f0: 115, f1: 85, dur: 0.05, gain: 0.085, delay: 0.065 });
        break;
      case "undo":
        tone(ctx, { type: "sine", f0: 330, f1: 440, dur: 0.06, gain: 0.06 });
        break;
      case "tool":
        tone(ctx, { type: "triangle", f0: 440, f1: 500, dur: 0.02, gain: 0.035 });
        break;
    }
  } catch {
    // ignore audio errors
  }
}
