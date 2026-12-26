/**
 * Loudness measurement + normalization gain helpers (pure, DOM-free).
 *
 * Honest approximation of integrated loudness: plain RMS across all
 * channels, converted with LUFS ≈ 20·log10(RMS) − 0.691.
 *
 * What this is NOT: there is no K-weighting, no per-channel weighting,
 * no momentary/short-term gating (unlike true ITU-R BS.1770). For a
 * full-scale 1 kHz sine this reads ≈ −3.70 LUFS where true BS.1770
 * reads ≈ −3.01 LUFS — the 0.69 dB gap is the K-filter's 1 kHz lift,
 * which we skip. For full-bandwidth program material it typically lands
 * within ~1 dB of a real meter.
 *
 * Good enough for an export "normalize to −14 LUFS" convenience target;
 * not for broadcast compliance.
 */

/** Structural minimum of AudioBuffer so this file stays DOM-free and unit-testable. */
export interface LoudnessBuffer {
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

/** Default normalization target (YouTube/Spotify-style streaming target). */
export const TARGET_LOUDNESS_LUFS = -14;

/** Hard safety clamp on normalization gain (dB). */
export const MAX_NORMALIZE_GAIN_DB = 24;

/**
 * Approximate integrated loudness of a buffer in LUFS.
 * Returns -Infinity for silence / empty buffers.
 */
export function measureIntegratedLoudness(buffer: LoudnessBuffer): number {
  const nCh = buffer.numberOfChannels;
  if (nCh <= 0) return -Infinity;
  let sumSq = 0;
  let n = 0;
  for (let c = 0; c < nCh; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      sumSq += v * v;
    }
    n += data.length;
  }
  if (n === 0) return -Infinity;
  const rms = Math.sqrt(sumSq / n);
  if (!(rms > 0)) return -Infinity;
  return 20 * Math.log10(rms) - 0.691;
}

/**
 * dB gain needed to move measured loudness to the target.
 * Silence/non-finite input → 0 dB (never touch it). Clamped to
 * ±MAX_NORMALIZE_GAIN_DB so a near-silent mix can't explode.
 */
export function gainForTarget(
  measuredLufs: number,
  targetLufs: number = TARGET_LOUDNESS_LUFS,
): number {
  if (!Number.isFinite(measuredLufs) || !Number.isFinite(targetLufs)) return 0;
  const db = targetLufs - measuredLufs;
  return Math.max(-MAX_NORMALIZE_GAIN_DB, Math.min(MAX_NORMALIZE_GAIN_DB, db));
}

/**
 * Scale every channel of the buffer in place by a dB gain.
 * Returns the applied linear gain.
 */
export function applyGainDb(buffer: LoudnessBuffer, gainDb: number): number {
  const g = Math.pow(10, gainDb / 20);
  if (!Number.isFinite(g) || g === 1) return g;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] *= g;
  }
  return g;
}
