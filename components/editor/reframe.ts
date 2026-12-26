/**
 * Auto reframe: follow the action in a landscape clip inside a
 * portrait/square project canvas (e.g. 16:9 source in a 9:16 timeline).
 *
 * How it works (honest description):
 * - The source video is sampled every ~0.5s at ~160px wide. For each
 *   sample we compute the x-centroid of changed pixels vs the previous
 *   frame (motion energy). Low-motion samples fall back to the previous
 *   pan (or frame center for the first sample).
 * - The centroid (0..1 across the source frame) is mapped to clip
 *   position keyframes (kfs.x, % of frame, 50 = centered) so the
 *   cover-fitted crop window follows the motion.
 * - The curve is smoothed with a moving average so the pan glides
 *   instead of jumping.
 *
 * What it does NOT do: it does not change the project canvas size, and
 * it assumes the canvas aspect matches `targetAspect` (the normal
 * reframe workflow: vertical project, landscape clip). If the source is
 * already as narrow as the target, there is nothing to pan and the
 * result is a flat centered curve.
 *
 * Self-contained: does not touch engine.ts. Only the async sampler
 * touches the DOM (video/canvas); the math is DOM-free and unit-tested.
 */
import type { Clip, Keyframe } from "./types";
import { sourceTimeAt } from "./types";

export type ReframeAspect = "9:16" | "1:1";

export function aspectValue(a: ReframeAspect): number {
  return a === "9:16" ? 9 / 16 : 1;
}

/** One motion sample: t in source seconds, panX in % of frame (kfs.x units). */
export interface ReframeSample {
  t: number;
  /** 0..1 across the source frame width. */
  motionX: number;
  /** Resolved pan value for kfs.x. */
  panX: number;
}

export interface ReframeAnalysis {
  samples: ReframeSample[];
  /** Keyframes ready for clip.kfs.x; t is in SOURCE seconds. */
  kfs: Keyframe[];
  srcAspect: number;
  targetAspect: ReframeAspect;
  /** True when the source is already narrow enough that no pan is needed. */
  flat: boolean;
}

/**
 * x-centroid of changed pixels between two grayscale frames.
 * Returns null when too few pixels changed (static shot).
 */
export function motionCentroidX(
  prev: Uint8Array | Uint8ClampedArray,
  cur: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  threshold = 24,
  minFraction = 0.002,
): number | null {
  let sumX = 0;
  let count = 0;
  const total = w * h;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (Math.abs(cur[i] - prev[i]) > threshold) {
        sumX += x;
        count++;
      }
    }
  }
  if (count < total * minFraction) return null;
  return sumX / count / w;
}

/**
 * Map a motion centroid (0..1 across source width) to a kfs.x value.
 * Derivation: with cover-fit, the drawn clip is dw = W * ratio wide where
 * ratio = srcAspect / targetAspect; centering the visible window on source
 * fraction f needs x = 50 + 100 * ratio * (0.5 - f). The centroid is
 * clamped so the crop window never leaves the frame.
 */
export function centroidToPanX(f: number, srcAspect: number, targetAspect: number): number {
  const ratio = srcAspect / targetAspect;
  if (ratio <= 1) return 50;
  const half = 0.5 / ratio; // half crop-window width, in source fractions
  const fc = Math.min(1 - half, Math.max(half, f));
  return 50 + 100 * ratio * (0.5 - fc);
}

/**
 * Moving-average smoothing of pan samples into keyframes.
 * windowSec: full width of the averaging window (default 1.5s).
 * Pure and unit-tested.
 */
export function smoothPanCurve(samples: ReframeSample[], windowSec = 1.5): Keyframe[] {
  if (samples.length === 0) return [];
  const half = windowSec / 2;
  return samples.map((s) => {
    let acc = 0;
    let n = 0;
    for (const o of samples) {
      if (Math.abs(o.t - s.t) <= half) {
        acc += o.panX;
        n++;
      }
    }
    return { t: s.t, v: n > 0 ? acc / n : s.panX };
  });
}

/**
 * Map source-time keyframes onto a clip's local timeline.
 * Inverts the time-remap curve (bisection on sourceTimeAt) so the
 * analysis of the whole asset lands on the clip's in/out window.
 * Samples outside the clip's source range are dropped.
 */
export function mapKfsToClipLocal(kfs: Keyframe[], clip: Clip): Keyframe[] {
  const dur = Math.max(0.01, clip.out - clip.in);
  const toLocal = (srcT: number): number => {
    const target = Math.min(Math.max(srcT, clip.in), clip.out);
    const kfs2 = clip.speedKfs ?? [];
    if (kfs2.length === 0) return (target - clip.in) / Math.max(0.01, clip.speed);
    let lo = 0;
    let hi = Math.max(1, dur * 8);
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      if (sourceTimeAt(clip, mid) < target) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const out: Keyframe[] = [];
  for (const k of kfs) {
    if (k.t < clip.in - 1e-3 || k.t > clip.out + 1e-3) continue;
    out.push({ ...k, t: toLocal(k.t) });
  }
  return out.sort((a, b) => a.t - b.t);
}

/* ---------------- browser sampler (DOM) ---------------- */

function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      resolve();
    };
    const onError = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      reject(new Error("seek failed"));
    };
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    try {
      video.currentTime = t;
    } catch (e) {
      onError();
      void e;
    }
  });
}

function toGrayscale(data: Uint8ClampedArray): Uint8Array {
  const n = data.length / 4;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
  }
  return out;
}

/**
 * Analyze a video element for auto-reframe. The caller creates the
 * offscreen element, e.g.:
 *
 *   const v = document.createElement("video");
 *   v.muted = true; v.preload = "auto"; v.src = assetUrl;
 *   await new Promise((r) => { v.onloadedmetadata = r; v.load(); });
 *   const analysis = await analyzeReframe(v, "9:16");
 *
 * onProgress(0..1) is called as samples complete. Throws on seek/decode
 * failure so the caller can surface an error and skip reframing.
 */
export async function analyzeReframe(
  videoEl: HTMLVideoElement,
  targetAspect: ReframeAspect,
  opts: { stepSec?: number; width?: number; onProgress?: (p: number) => void } = {},
): Promise<ReframeAnalysis> {
  const stepSec = opts.stepSec ?? 0.5;
  const width = opts.width ?? 160;
  const duration = videoEl.duration;
  if (!isFinite(duration) || duration <= 0) {
    throw new Error("Video has no playable duration.");
  }
  const vw = videoEl.videoWidth || 16;
  const vh = videoEl.videoHeight || 9;
  const srcAspect = vw / vh;
  const target = aspectValue(targetAspect);
  const flat = srcAspect <= target;

  const canvas = document.createElement("canvas");
  const cw = width;
  const ch = Math.max(8, Math.round((width * vh) / vw));
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not get 2d context for reframe analysis.");

  const samples: ReframeSample[] = [];
  let prev: Uint8Array | null = null;
  let lastPan = 50;
  let lastF = 0.5;
  const times: number[] = [];
  for (let t = 0; t < duration; t += stepSec) times.push(t);
  if (times[times.length - 1] < duration - 0.05) times.push(Math.max(0, duration - 0.05));

  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    await seekTo(videoEl, t);
    ctx.drawImage(videoEl, 0, 0, cw, ch);
    const gray = toGrayscale(ctx.getImageData(0, 0, cw, ch).data);
    if (!flat && prev) {
      const f = motionCentroidX(prev, gray, cw, ch);
      if (f !== null) lastF = f;
    }
    const panX = flat ? 50 : centroidToPanX(lastF, srcAspect, target);
    // Ease toward the target so a single jumpy sample can't teleport the crop.
    lastPan = lastPan + (panX - lastPan) * (prev ? 0.6 : 1);
    samples.push({ t, motionX: lastF, panX: lastPan });
    prev = gray;
    opts.onProgress?.((i + 1) / times.length);
    // Yield so the UI stays responsive during long analyses.
    if (i % 20 === 19) await new Promise((r) => setTimeout(r, 0));
  }

  const kfs = smoothPanCurve(samples);
  return { samples, kfs, srcAspect, targetAspect, flat };
}
