/**
 * Pure helpers for the standalone ClipMint tools (extract audio, video
 * thumbnail). No DOM / Web Audio here so everything is unit-testable
 * under node — see tests/tools.ts.
 */

/** Clamp a [start, end] range (seconds) into [0, duration]; end > start. */
export function clampRange(
  start: number,
  end: number,
  duration: number,
): { start: number; end: number } {
  const dur = Math.max(0, isFinite(duration) ? duration : 0);
  let s = isFinite(start) ? start : 0;
  let e = isFinite(end) && end > 0 ? end : dur;
  s = Math.min(Math.max(0, s), dur);
  e = Math.min(Math.max(0, e), dur);
  if (e <= s) e = Math.min(dur, s + 0.1);
  if (e <= s) s = Math.max(0, e - 0.1);
  return { start: s, end: e };
}

/** "1:23.4" clock label for tool UIs. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, isFinite(seconds) ? seconds : 0);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}:${rem.toFixed(1).padStart(4, "0")}`;
}

/** File name without its extension, safe for a download name. */
export function baseName(fileName: string): string {
  const clean = fileName.replace(/\.[^.]+$/, "").replace(/[^\w\- ]+/g, "").trim();
  return clean || "clipmint";
}

export interface WavOptions {
  /** Trim start, seconds (default 0). */
  startSec?: number;
  /** Trim end, seconds (default: full length). */
  endSec?: number;
  /** Downmix to mono (default: keep up to 2 channels). */
  mono?: boolean;
}

/**
 * Encode float channel data as a 16-bit PCM WAV file (RIFF).
 * Channels beyond the first two are dropped; a mono source stays mono
 * unless `mono` is false and only one channel exists (still mono —
 * we never fake a second channel).
 */
export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  opts: WavOptions = {},
): Uint8Array {
  if (channels.length === 0 || sampleRate <= 0) {
    throw new Error("Nothing to encode — no audio samples.");
  }
  const srcFrames = Math.min(...channels.map((c) => c.length));
  const duration = srcFrames / sampleRate;
  const { start, end } = clampRange(opts.startSec ?? 0, opts.endSec ?? duration, duration);
  const startFrame = Math.floor(start * sampleRate);
  const endFrame = Math.min(srcFrames, Math.ceil(end * sampleRate));
  const frames = Math.max(0, endFrame - startFrame);
  if (frames === 0) throw new Error("The selected range is empty.");

  const outChannels = opts.mono ? 1 : Math.min(2, channels.length);
  const bytesPerSample = 2;
  const blockAlign = outChannels * bytesPerSample;
  const dataBytes = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, outChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let off = 44;
  for (let i = 0; i < frames; i++) {
    const idx = startFrame + i;
    for (let ch = 0; ch < outChannels; ch++) {
      let sample: number;
      if (opts.mono && channels.length > 1) {
        let sum = 0;
        for (const c of channels) sum += c[idx] ?? 0;
        sample = sum / channels.length;
      } else {
        sample = channels[ch][idx] ?? 0;
      }
      const clamped = Math.max(-1, Math.min(1, sample));
      // Asymmetric scale so -1 maps to -32768 and +1 to +32767.
      view.setInt16(off, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
      off += 2;
    }
  }
  return new Uint8Array(buffer);
}

/** Estimated WAV byte size for a range — shown before download. */
export function wavByteSize(
  durationSec: number,
  sampleRate: number,
  channels: number,
): number {
  return 44 + Math.max(0, Math.round(durationSec * sampleRate)) * Math.max(1, channels) * 2;
}

/**
 * Source rectangle for "cover" fitting a video frame into a target box
 * (e.g. a 1280×720 YouTube thumbnail) without stretching: crop the
 * longer dimension, centered.
 */
export function coverCropRect(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
): { sx: number; sy: number; sw: number; sh: number } {
  if (srcW <= 0 || srcH <= 0 || targetW <= 0 || targetH <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(0, srcW), sh: Math.max(0, srcH) };
  }
  const srcAspect = srcW / srcH;
  const targetAspect = targetW / targetH;
  if (srcAspect > targetAspect) {
    const sw = srcH * targetAspect;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
  }
  const sh = srcW / targetAspect;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}
