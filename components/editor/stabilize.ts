/**
 * Stabilizer (Beta): translational + mild rotational stabilization via
 * block matching on downscaled grayscale frames.
 *
 * Method (honest description):
 * - The video is sampled ~4x/second at ~96px wide and converted to
 *   grayscale. For each consecutive pair, a center block is matched
 *   against the next frame with sum-of-absolute-differences (SAD)
 *   search in a ±12px window, giving the frame-to-frame content
 *   displacement. Two extra blocks (left/right thirds) estimate roll
 *   from the difference of their vertical displacements.
 * - Displacements accumulate into a raw camera path; the path is
 *   smoothed with a moving average, and the correction
 *   (smooth − raw) is written as position/rotation keyframes, which
 *   counter-move the clip to cancel the shake.
 * - Because counter-moving reveals frame edges, the coordinator must
 *   scale the clip up (e.g. scale 110) when applying stabilization.
 *
 * Limits: translation + roll only (no zoom/perspective), struggles on
 * low-texture footage (sky, blank walls) where block matching has
 * nothing to lock onto, and fast whip-pans are intentionally left
 * mostly intact by the smoothing window.
 *
 * Only the async sampler touches the DOM; all math is DOM-free and
 * unit-tested.
 */
import type { Keyframe } from "./types";

export interface StabilizationResult {
  /** t in SOURCE seconds; v = 50 + correction (% of frame width). */
  dx: Keyframe[];
  /** t in SOURCE seconds; v = 50 + correction (% of frame height). */
  dy: Keyframe[];
  /** t in SOURCE seconds; v = correction in degrees (base 0). */
  rot: Keyframe[];
  /** Number of analyzed samples. */
  samples: number;
}

export interface Vec {
  x: number;
  y: number;
}

/**
 * SAD block match: find where the bw×bh block at (bx,by) in `prev`
 * best matches in `cur`, searching offsets in [-range, +range].
 * Returns the displacement (dx, dy) in `cur` relative to the block
 * position in `prev`, plus the best SAD score.
 */
export function sadMatch(
  prev: Uint8Array | Uint8ClampedArray,
  pw: number,
  ph: number,
  cur: Uint8Array | Uint8ClampedArray,
  cw: number,
  ch: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  range: number,
): { dx: number; dy: number; sad: number } {
  let bestDx = 0;
  let bestDy = 0;
  let bestSad = Infinity;
  const minX = Math.max(-range, -bx);
  const maxX = Math.min(range, cw - (bx + bw));
  const minY = Math.max(-range, -by);
  const maxY = Math.min(range, ch - (by + bh));
  for (let dy = minY; dy <= maxY; dy++) {
    for (let dx = minX; dx <= maxX; dx++) {
      let sad = 0;
      for (let y = 0; y < bh; y++) {
        const pr = (by + y) * pw + bx;
        const cr = (by + dy + y) * cw + (bx + dx);
        for (let x = 0; x < bw; x++) {
          sad += Math.abs(cur[cr + x] - prev[pr + x]);
        }
        if (sad >= bestSad) break; // early exit
      }
      if (sad < bestSad) {
        bestSad = sad;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }
  return { dx: bestDx, dy: bestDy, sad: bestSad };
}

/**
 * Moving-average smoothing of a 2D path. window = full width in samples.
 * Pure.
 */
export function smoothVecPath(path: Vec[], window: number): Vec[] {
  if (path.length === 0) return [];
  const half = Math.floor(window / 2);
  return path.map((_, i) => {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(path.length - 1, i + half); j++) {
      sx += path[j].x;
      sy += path[j].y;
      n++;
    }
    return { x: sx / n, y: sy / n };
  });
}

/**
 * Roll (in radians) implied by the vertical displacements of two blocks
 * whose centers are xL and xR apart. Pure.
 */
export function rollFromDy(dyL: number, dyR: number, xL: number, xR: number): number {
  const dx = xR - xL;
  if (Math.abs(dx) < 1e-6) return 0;
  return Math.atan2(dyR - dyL, dx);
}

/**
 * Stabilization correction = smoothed path − raw path, as keyframes.
 * base: kfs base value (50 for x/y, 0 for rotation). dim: frame dimension
 * in the same units as the corrections (px) so v lands in % of frame.
 */
export function correctionsToKfs(
  times: number[],
  corrections: Vec[],
  baseX: number,
  baseY: number,
  dimW: number,
  dimH: number,
): { dx: Keyframe[]; dy: Keyframe[] } {
  const dx: Keyframe[] = [];
  const dy: Keyframe[] = [];
  for (let i = 0; i < times.length; i++) {
    dx.push({ t: times[i], v: baseX + (corrections[i].x / dimW) * 100 });
    dy.push({ t: times[i], v: baseY + (corrections[i].y / dimH) * 100 });
  }
  return { dx, dy };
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
    } catch {
      onError();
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
 * Estimate stabilization keyframes for a video element. Caller creates
 * the offscreen element (muted, preload auto, src set, metadata loaded).
 * Returns keyframes with t in SOURCE seconds; the coordinator maps them
 * onto the clip (see mapKfsToClipLocal in reframe.ts) and must scale the
 * clip up (~110) to hide the counter-move edges.
 * onProgress(0..1) reports progress. Throws on seek/decode failure.
 */
export async function estimateStabilization(
  videoEl: HTMLVideoElement,
  opts: {
    stepSec?: number;
    width?: number;
    blockSize?: number;
    searchRange?: number;
    smoothWindow?: number;
    onProgress?: (p: number) => void;
  } = {},
): Promise<StabilizationResult> {
  const stepSec = opts.stepSec ?? 0.25;
  const width = opts.width ?? 96;
  const block = opts.blockSize ?? 24;
  const range = opts.searchRange ?? 12;
  const smoothWindow = opts.smoothWindow ?? 5; // samples (~1.25s at 0.25s steps)
  const duration = videoEl.duration;
  if (!isFinite(duration) || duration <= 0) {
    throw new Error("Video has no playable duration.");
  }
  const vw = videoEl.videoWidth || 16;
  const vh = videoEl.videoHeight || 9;

  const canvas = document.createElement("canvas");
  const cw = width;
  const ch = Math.max(16, Math.round((width * vh) / vw));
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not get 2d context for stabilization.");

  const times: number[] = [];
  for (let t = 0; t < duration; t += stepSec) times.push(t);
  if (times[times.length - 1] < duration - 0.05) times.push(Math.max(0, duration - 0.05));

  // Raw camera path (accumulated), sampled per frame.
  const raw: Vec[] = [{ x: 0, y: 0 }];
  const rawRoll: number[] = [0];
  const cx = Math.floor(cw / 2 - block / 2);
  const cy = Math.floor(ch / 2 - block / 2);
  const lx = Math.floor(cw / 4 - block / 2);
  const rx = Math.floor((3 * cw) / 4 - block / 2);

  let prev: Uint8Array | null = null;
  for (let i = 0; i < times.length; i++) {
    await seekTo(videoEl, times[i]);
    ctx.drawImage(videoEl, 0, 0, cw, ch);
    const gray = toGrayscale(ctx.getImageData(0, 0, cw, ch).data);
    if (prev) {
      const center = sadMatch(prev, cw, ch, gray, cw, ch, cx, cy, block, block, range);
      const left = sadMatch(prev, cw, ch, gray, cw, ch, lx, cy, block, block, range);
      const right = sadMatch(prev, cw, ch, gray, cw, ch, rx, cy, block, block, range);
      const p = raw[raw.length - 1];
      // Content displaced by (dx,dy) => camera moved the opposite way.
      raw.push({ x: p.x - center.dx, y: p.y - center.dy });
      const dRoll = rollFromDy(left.dy, right.dy, lx + block / 2, rx + block / 2);
      rawRoll.push(rawRoll[rawRoll.length - 1] + dRoll);
    }
    prev = gray;
    opts.onProgress?.((i + 1) / times.length);
    if (i % 20 === 19) await new Promise((r) => setTimeout(r, 0));
  }

  const smooth = smoothVecPath(raw, smoothWindow);
  const corrections: Vec[] = raw.map((p, i) => ({
    x: smooth[i].x - p.x,
    y: smooth[i].y - p.y,
  }));
  const smoothRoll = smoothVecPath(
    rawRoll.map((r) => ({ x: r, y: 0 })),
    smoothWindow,
  ).map((v) => v.x);
  // Mild roll: clamp the rotational correction to ±5 degrees.
  const rot: Keyframe[] = times.map((t, i) => {
    const corrDeg = ((smoothRoll[i] - rawRoll[i]) * 180) / Math.PI;
    return { t, v: Math.max(-5, Math.min(5, corrDeg)) };
  });

  const { dx, dy } = correctionsToKfs(times, corrections, 50, 50, cw, ch);
  return { dx, dy, rot, samples: times.length };
}
