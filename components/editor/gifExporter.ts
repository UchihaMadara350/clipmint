/**
 * Animated GIF export for ClipMint.
 *
 * Renders a timeline range frame-by-frame on an offscreen canvas with the
 * same VideoEngine.renderFrameAccurate() path as the MP4 exporter (exact
 * seeks, frame-accurate), then encodes with gifenc (256-color palette
 * quantization per frame).
 *
 * Watermark: renderFrameAccurate() forces the preview watermark off for the
 * internal render and restores it afterwards — the GIF path is clean by
 * construction. See watermark.ts.
 *
 * Pure helpers (gifFrameTimes, gifFrameCount, gifDurationGuard) are DOM-free
 * and unit-tested in tests/editor6.ts.
 */
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { VideoEngine, type RenderEnv } from "./engine";
import type {
  Asset,
  Clip,
  ClipTransition,
  MixerState,
  Sequence,
  TextOverlay,
  TrackVis,
} from "./types";
import { resolveClips, totalDuration } from "./types";

export interface GifExportInputs {
  clips: Clip[];
  assets: Asset[];
  captions: TextOverlay[];
  transitions: ClipTransition[];
  trackVis: TrackVis;
  mixer: MixerState;
  sequences: Sequence[];
}

export interface GifOptions {
  width: number;
  height: number;
  fps: number;
  /** Timeline range start, seconds. */
  start: number;
  /** Timeline range end, seconds. */
  end: number;
  onProgress: (p: number) => void;
  signal?: AbortSignal;
}

export const GIF_FPS_OPTIONS = [10, 12, 15] as const;

export const GIF_SIZES = [
  { id: "480p", label: "480p — small file", width: 854, height: 480 },
  { id: "720p", label: "720p — sharper", width: 1280, height: 720 },
] as const;

export type GifSizeId = (typeof GIF_SIZES)[number]["id"];

/** Hard cap on GIF length (seconds): GIFs get enormous fast. */
export const GIF_MAX_DURATION = 15;

/** Above this length we show an honest "large file" warning in the UI. */
export const GIF_LARGE_WARN_DURATION = 6;

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Export cancelled.", "AbortError");
}

/**
 * Frame sample times for a GIF of `duration` seconds at `fps`.
 * Pure: first frame at t=0, count = round(duration * fps).
 */
export function gifFrameTimes(duration: number, fps: number): number[] {
  const n = gifFrameCount(duration, fps);
  const times: number[] = [];
  for (let f = 0; f < n; f++) times.push(f / fps);
  return times;
}

/** Number of frames a GIF render will produce. Pure. */
export function gifFrameCount(duration: number, fps: number): number {
  return Math.max(1, Math.round(Math.max(0, duration) * Math.max(1, fps)));
}

/**
 * Honest guard for the GIF path. Returns null when the range is fine,
 * otherwise a human-readable reason to show (and block) in the UI.
 */
export function gifDurationGuard(start: number, end: number): string | null {
  const d = end - start;
  if (!isFinite(d) || d <= 0) return "Pick a range with a positive length.";
  if (d > GIF_MAX_DURATION)
    return `GIFs are capped at ${GIF_MAX_DURATION}s — a longer GIF would be enormous. Trim the range or export MP4 instead.`;
  return null;
}

/** True when the range is long enough to deserve the large-file warning. */
export function gifNeedsSizeWarning(start: number, end: number): boolean {
  return end - start > GIF_LARGE_WARN_DURATION;
}

/** Rough, honest file-size hint shown after render (bytes). No fake precision. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function renderGIF(
  inputs: GifExportInputs,
  opts: GifOptions,
): Promise<Blob> {
  const guard = gifDurationGuard(opts.start, opts.end);
  if (guard) throw new Error(guard);
  const fullDuration = totalDuration(inputs.clips);
  if (fullDuration <= 0) throw new Error("Nothing to export — the timeline is empty.");
  if (opts.start >= fullDuration)
    throw new Error("The GIF range starts after the timeline ends.");

  const duration = Math.min(opts.end, fullDuration) - opts.start;
  const canvas = document.createElement("canvas");
  canvas.width = opts.width;
  canvas.height = opts.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not get a 2D canvas context for GIF export.");
  const engine = new VideoEngine(canvas);
  const env: RenderEnv = {
    items: resolveClips(inputs.clips, inputs.assets),
    captions: inputs.captions,
    transitions: inputs.transitions,
    trackVis: inputs.trackVis,
    mixer: inputs.mixer,
    sequences: inputs.sequences,
    assets: inputs.assets,
  };

  const times = gifFrameTimes(duration, opts.fps);
  const delayMs = Math.round(1000 / opts.fps);
  const gif = GIFEncoder();
  try {
    for (let i = 0; i < times.length; i++) {
      checkAbort(opts.signal);
      const t = opts.start + times[i];
      // Watermark is forced off inside renderFrameAccurate — GIFs stay clean.
      await engine.renderFrameAccurate(t, env);
      const img = ctx.getImageData(0, 0, opts.width, opts.height);
      const palette = quantize(img.data, 256, { format: "rgba4444" });
      const index = applyPalette(img.data, palette, "rgba4444");
      gif.writeFrame(index, opts.width, opts.height, {
        palette,
        delay: delayMs,
        first: i === 0,
      });
      opts.onProgress((i + 1) / times.length);
    }
  } finally {
    engine.dispose();
  }
  checkAbort(opts.signal);
  gif.finish();
  const raw = gif.bytes();
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  return new Blob([copy.buffer], { type: "image/gif" });
}
