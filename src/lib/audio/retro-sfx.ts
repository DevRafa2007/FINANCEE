// Synthesized 8-bit retro sound effects via Web Audio API (zero external assets, 100% free)

export type RetroSfxType = "click" | "coin" | "levelup" | "chest" | "damage" | "error" | "flame";

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtor();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  wave: OscillatorType = "square",
  gainValue = 0.06
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(gainValue, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration);
}

export function playRetroSfx(type: RetroSfxType, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (type) {
    case "click":
      playTone(ctx, 640, 0, 0.04, "square", 0.04);
      break;
    case "coin":
      playTone(ctx, 987.77, 0, 0.07, "square", 0.06);
      playTone(ctx, 1318.51, 0.07, 0.16, "square", 0.06);
      break;
    case "levelup":
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        playTone(ctx, f, i * 0.08, 0.12, "square", 0.06)
      );
      break;
    case "chest":
      [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) =>
        playTone(ctx, f, i * 0.07, 0.14, "triangle", 0.08)
      );
      break;
    case "damage":
      playTone(ctx, 220, 0, 0.08, "sawtooth", 0.07);
      playTone(ctx, 140, 0.08, 0.12, "sawtooth", 0.07);
      break;
    case "flame":
      playTone(ctx, 587.33, 0, 0.06, "triangle", 0.06);
      playTone(ctx, 880, 0.06, 0.12, "triangle", 0.07);
      break;
    case "error":
      playTone(ctx, 180, 0, 0.15, "sawtooth", 0.06);
      break;
  }
}
