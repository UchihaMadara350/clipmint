/**
 * Audio FX + auto-ducking math. Pure functions — no Web Audio, no DOM —
 * so they are unit-testable. The same math drives the live gain envelopes
 * and the OfflineAudioContext export.
 */

export interface DialogueRange {
  start: number;
  end: number;
}

/**
 * Is a track audible in an offline export? Mirrors the preview: a hidden
 * track is silent, but a LOCKED track still plays — locking only blocks
 * editing. (The exporter used to mute locked tracks, so a locked music
 * bed vanished from MP4 exports while sounding fine in preview.)
 */
export function trackAudibleInExport(
  vis: { locked: boolean; visible: boolean } | undefined,
): boolean {
  return !vis || vis.visible;
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);
export const gainToDb = (gain: number) => 20 * Math.log10(Math.max(1e-9, gain));

/**
 * Instantaneous ducking target at time t: reduced while any dialogue range
 * is active, unity otherwise. amountDb >= 0.
 */
export function duckTargetAt(
  t: number,
  ranges: DialogueRange[],
  amountDb: number,
): number {
  const active = ranges.some((r) => t >= r.start && t < r.end);
  return active ? dbToGain(-Math.max(0, amountDb)) : 1;
}

/**
 * Smooth an instantaneous ducking-target curve into an envelope with
 * attack (closing) / release (opening) time constants.
 */
export function smoothDuckCurve(
  targets: Float32Array,
  sampleRate: number,
  attack: number,
  release: number,
): Float32Array {
  const out = new Float32Array(targets.length);
  const aCoef = 1 - Math.exp(-1 / (Math.max(1e-4, attack) * sampleRate));
  const rCoef = 1 - Math.exp(-1 / (Math.max(1e-4, release) * sampleRate));
  let prev = targets.length > 0 ? targets[0] : 1;
  for (let i = 0; i < targets.length; i++) {
    const tg = targets[i];
    const coef = tg < prev ? aCoef : rCoef;
    prev = prev + (tg - prev) * coef;
    out[i] = prev;
  }
  return out;
}

/**
 * Noise-gate gain curve for an offline buffer.
 * RMS is measured in ~10ms windows; the gate opens above thresholdDb
 * and closes below it, with attack/release smoothing.
 */
export function gateCurveFromSamples(
  samples: Float32Array,
  sampleRate: number,
  thresholdDb: number,
  attack: number,
  release: number,
): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  if (n === 0) return out;
  const window = Math.max(1, Math.floor(sampleRate * 0.01));
  const aCoef = 1 - Math.exp(-1 / (Math.max(1e-4, attack) * sampleRate));
  const rCoef = 1 - Math.exp(-1 / (Math.max(1e-4, release) * sampleRate));
  let gain = 0;
  let target = 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    sum += s * s;
    count++;
    if (count === window || i === n - 1) {
      const rmsDb = gainToDb(Math.sqrt(sum / Math.max(1, count)));
      sum = 0;
      count = 0;
      target = rmsDb > thresholdDb ? 1 : 0;
    }
    const coef = target > gain ? aCoef : rCoef;
    gain = gain + (target - gain) * coef;
    out[i] = gain;
  }
  return out;
}

/**
 * Gate envelope from a pre-computed energy envelope (e.g. synthesized bus
 * energy at 10Hz): threshold comparison against thresholdDb^2, smoothed with
 * the gate's attack/release. Pure helper shared by the offline bus gate.
 */
export function gateEnvelopeFromEnergy(
  energy: Float32Array,
  thresholdDb: number,
  attack: number,
  release: number,
  hz: number,
): Float32Array {
  const n = energy.length;
  const out = new Float32Array(n);
  if (n === 0) return out;
  const thr = dbToGain(thresholdDb);
  const thrE = thr * thr;
  const aCoef = 1 - Math.exp(-1 / (Math.max(1e-4, attack) * hz));
  const rCoef = 1 - Math.exp(-1 / (Math.max(1e-4, release) * hz));
  let gain = 0;
  for (let i = 0; i < n; i++) {
    const target = energy[i] >= thrE ? 1 : 0;
    const coef = target > gain ? aCoef : rCoef;
    gain += (target - gain) * coef;
    out[i] = gain;
  }
  return out;
}

/**
 * Build per-sample ducking curves for a music source over a duration,
 * sampled at the given rate. t0 is the global start time of the curve.
 * Export uses these for setValueCurveAtTime; preview computes the same
 * target per frame.
 */
export function buildDuckGainCurve(
  dialogue: DialogueRange[],
  amountDb: number,
  attack: number,
  release: number,
  duration: number,
  sampleRate: number,
  t0 = 0,
): Float32Array {
  const n = Math.max(1, Math.floor(duration * sampleRate));
  const targets = new Float32Array(n);
  for (let i = 0; i < n; i++) targets[i] = duckTargetAt(t0 + i / sampleRate, dialogue, amountDb);
  return smoothDuckCurve(targets, sampleRate, attack, release);
}
