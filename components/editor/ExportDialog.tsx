"use client";

import { useState } from "react";
import {
  MP4_QUALITIES,
  webCodecsAvailable,
  type Mp4QualityId,
} from "./exporter";
import {
  GIF_FPS_OPTIONS,
  GIF_SIZES,
  gifDurationGuard,
  gifFrameCount,
  gifNeedsSizeWarning,
  formatBytes,
  type GifSizeId,
} from "./gifExporter";

export interface ExportJobConfig {
  format: "mp4" | "webm" | "gif" | "wav";
  width: number;
  height: number;
  fps: number;
  quality: Mp4QualityId;
  /** When true, renderMP4 normalizes the mix toward -14 LUFS. Default off. */
  normalizeLoudness?: boolean;
  name: string;
  /** GIF-only: timeline range in seconds. */
  gifStart?: number;
  gifEnd?: number;
  /** GIF-only: rendered byte size, filled in after the render. */
  gifBytes?: number;
}

export interface ExportJob extends ExportJobConfig {
  id: string;
  status: "queued" | "rendering" | "done" | "error";
  progress: number;
  error?: string;
  url?: string;
}

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  projectName: string;
  webmSupported: boolean;
  jobs: ExportJob[];
  queueRunning: boolean;
  onAddJob: (cfg: ExportJobConfig) => void;
  onRemoveJob: (id: string) => void;
  onRenderQueue: () => void;
  onCancelQueue: () => void;
  onQuickWebm: () => void;
  /** Full timeline duration, seconds — used as the default GIF range. */
  timelineDuration: number;
}

export const RESOLUTIONS = [
  { id: "720p", label: "720p HD", width: 1280, height: 720 },
  { id: "1080p", label: "1080p Full HD", width: 1920, height: 1080 },
  { id: "2160p", label: "2160p 4K", width: 3840, height: 2160 },
] as const;

const sel =
  "rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500";

const statusLabel: Record<ExportJob["status"], string> = {
  queued: "Queued",
  rendering: "Rendering",
  done: "Done",
  error: "Failed",
};

export default function ExportDialog({
  open,
  onClose,
  projectName,
  webmSupported,
  jobs,
  queueRunning,
  onAddJob,
  onRemoveJob,
  onRenderQueue,
  onCancelQueue,
  onQuickWebm,
  timelineDuration,
}: ExportDialogProps) {
  const [resId, setResId] = useState<string>("1080p");
  const [fps, setFps] = useState(30);
  const [quality, setQuality] = useState<Mp4QualityId>("medium");
  const [normalize, setNormalize] = useState(false);
  const [gifSizeId, setGifSizeId] = useState<GifSizeId>("480p");
  const [gifFps, setGifFps] = useState<number>(12);
  const [gifStart, setGifStart] = useState("0");
  const [gifEnd, setGifEnd] = useState("");
  const [gifError, setGifError] = useState<string | null>(null);
  const hasWebCodecs = webCodecsAvailable();
  const queued = jobs.filter((j) => j.status === "queued" || j.status === "rendering");
  const is4k = resId === "2160p";

  if (!open) return null;

  const addMp4 = () => {
    const res = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1];
    const q = MP4_QUALITIES.find((x) => x.id === quality) ?? MP4_QUALITIES[1];
    onAddJob({
      format: "mp4",
      width: res.width,
      height: res.height,
      fps,
      quality,
      normalizeLoudness: normalize,
      name: `${projectName} · MP4 ${res.label} ${fps}fps ${q.label.split(" — ")[0]}${normalize ? " · -14 LUFS" : ""}`,
    });
  };

  const pickResolution = (v: string) => {
    setResId(v);
    // 4K at a low bitrate looks bad — default to the 4K-ready bitrate preset.
    if (v === "2160p") setQuality("ultra");
  };

  const gifRange = (): { start: number; end: number } => {
    const start = Math.max(0, parseFloat(gifStart) || 0);
    const rawEnd = gifEnd.trim() === "" ? timelineDuration : parseFloat(gifEnd) || 0;
    return { start, end: Math.min(rawEnd, timelineDuration) };
  };

  const addGif = () => {
    const size = GIF_SIZES.find((s) => s.id === gifSizeId) ?? GIF_SIZES[0];
    const { start, end } = gifRange();
    const guard = gifDurationGuard(start, end);
    if (guard) {
      setGifError(guard);
      return;
    }
    setGifError(null);
    onAddJob({
      format: "gif",
      width: size.width,
      height: size.height,
      fps: gifFps,
      quality: "medium",
      gifStart: start,
      gifEnd: end,
      name: `${projectName} · GIF ${size.label.split(" — ")[0]} ${gifFps}fps ${start.toFixed(1)}-${end.toFixed(1)}s`,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-700 bg-[#1e1e21] p-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Export"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">Export</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            aria-label="Close export dialog"
          >
            ×
          </button>
        </div>

        {/* MP4 */}
        <div className="mb-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
          <p className="text-xs font-bold text-zinc-100">
            MP4 · H.264 + AAC{" "}
            <span className="ml-1 rounded bg-blue-600/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-300">
              NEW
            </span>
          </p>
          {hasWebCodecs ? (
            <>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                Offline render — every frame is drawn and encoded in the
                background. Slower than realtime, but frame-accurate (speed
                ramps, chroma, captions included).
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Resolution
                  </span>
                  <select value={resId} onChange={(e) => pickResolution(e.target.value)} className={`${sel} w-full`}>
                    {RESOLUTIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Frame rate
                  </span>
                  <select value={fps} onChange={(e) => setFps(Number(e.target.value))} className={`${sel} w-full`}>
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Quality
                  </span>
                  <select value={quality} onChange={(e) => setQuality(e.target.value as Mp4QualityId)} className={`${sel} w-full`}>
                    {MP4_QUALITIES.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.label.split(" — ")[0]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {is4k && (
                <p className="mt-2 rounded-lg border border-amber-700/50 bg-amber-900/20 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-300">
                  4K renders are slow and use significant memory — keep the tab
                  focused until the render finishes.
                </p>
              )}
              <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-lg px-0.5 py-1">
                <input
                  type="checkbox"
                  checked={normalize}
                  onChange={(e) => setNormalize(e.target.checked)}
                  className="mt-0.5 accent-blue-600"
                />
                <span>
                  <span className="block text-[11px] font-semibold text-zinc-200">
                    Normalize loudness to -14 LUFS
                  </span>
                  <span className="block text-[10px] leading-relaxed text-zinc-500">
                    Measures the rendered mix and adjusts gain toward streaming
                    loudness (approximate measurement).
                  </span>
                </span>
              </label>
              <button
                type="button"
                onClick={addMp4}
                disabled={queueRunning}
                className="mt-2 w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
              >
                Add MP4 to queue
              </button>
            </>
          ) : (
            <p className="mt-1 text-[11px] leading-relaxed text-amber-300">
              MP4 export needs WebCodecs (Chrome or Edge on desktop). WebM is
              still available below.
            </p>
          )}
        </div>

        {/* Animated GIF */}
        <div className="mb-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
          <p className="text-xs font-bold text-zinc-100">
            Animated GIF{" "}
            <span className="ml-1 rounded bg-blue-600/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-300">
              NEW
            </span>
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
            Renders a timeline range frame-by-frame and encodes a
            palette-optimized GIF. No audio, no watermark — clean like every
            offline export.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                Size
              </span>
              <select value={gifSizeId} onChange={(e) => setGifSizeId(e.target.value as GifSizeId)} className={`${sel} w-full`}>
                {GIF_SIZES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                Frame rate
              </span>
              <select value={gifFps} onChange={(e) => setGifFps(Number(e.target.value))} className={`${sel} w-full`}>
                {GIF_FPS_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f} fps
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                From (seconds)
              </span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={gifStart}
                onChange={(e) => setGifStart(e.target.value)}
                className={`${sel} w-full`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                To (seconds)
              </span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={gifEnd}
                onChange={(e) => setGifEnd(e.target.value)}
                placeholder={timelineDuration.toFixed(1)}
                className={`${sel} w-full`}
              />
            </label>
          </div>
          {(() => {
            const { start, end } = gifRange();
            const frames = gifFrameCount(end - start, gifFps);
            return (
              <>
                <p className="mt-2 text-[10px] tabular-nums text-zinc-500">
                  {frames} frames · {(end - start).toFixed(1)}s range
                </p>
                {gifNeedsSizeWarning(start, end) && (
                  <p className="mt-1.5 rounded-lg border border-amber-700/50 bg-amber-900/20 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-300">
                    GIFs get large fast — a {((end - start) || 0).toFixed(0)}s
                    GIF at {gifFps} fps can be tens of megabytes. Shorten the
                    range or drop to 480p / 10 fps for sharing.
                  </p>
                )}
              </>
            );
          })()}
          {gifError && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-red-300">{gifError}</p>
          )}
          <button
            type="button"
            onClick={addGif}
            disabled={queueRunning || timelineDuration <= 0}
            className="mt-2 w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
          >
            Add GIF to queue
          </button>
        </div>

        {/* WAV audio */}
        <div className="mb-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
          <p className="text-xs font-bold text-zinc-100">
            WAV audio only{" "}
            <span className="ml-1 rounded bg-blue-600/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-300">
              NEW
            </span>
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
            Extract the timeline&apos;s full audio mix — music, dialogue,
            fades and effects — as a lossless 16-bit WAV file. No video is
            rendered, so it is fast.
          </p>
          <button
            type="button"
            onClick={() =>
              onAddJob({
                format: "wav",
                width: 0,
                height: 0,
                fps: 0,
                quality: "medium",
                normalizeLoudness: normalize,
                name: `${projectName} · WAV audio${normalize ? " · -14 LUFS" : ""}`,
              })
            }
            disabled={queueRunning || timelineDuration <= 0}
            className="mt-2 w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
          >
            Add WAV to queue
          </button>
        </div>

        {/* WebM */}
        <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
          <p className="text-xs font-bold text-zinc-100">WebM · VP9/VP8</p>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
            Realtime capture — plays the timeline once and records it. Quick,
            but not frame-accurate under speed ramps.
          </p>
          <button
            type="button"
            onClick={() => {
              onQuickWebm();
              onClose();
            }}
            disabled={!webmSupported || queueRunning}
            className="mt-2 w-full rounded-lg bg-zinc-800 px-3 py-2 text-xs font-bold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
          >
            Export WebM now
          </button>
        </div>

        {/* Queue */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-bold text-zinc-100">Render queue</p>
            {queueRunning ? (
              <button
                type="button"
                onClick={onCancelQueue}
                className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-600"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={onRenderQueue}
                disabled={queued.length === 0}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-40"
              >
                Render queue ({queued.length})
              </button>
            )}
          </div>
          {jobs.length === 0 ? (
            <p className="text-[11px] text-zinc-500">
              No jobs yet — configure an MP4, GIF or WAV above and add it to the queue.
            </p>
          ) : (
            <ul className="space-y-2">
              {jobs.map((j) => (
                <li key={j.id} className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 flex-1 truncate text-[11px] font-semibold text-zinc-200">
                      {j.name}
                    </p>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        j.status === "done"
                          ? "bg-green-600/20 text-green-300"
                          : j.status === "error"
                            ? "bg-red-600/20 text-red-300"
                            : j.status === "rendering"
                              ? "bg-blue-600/20 text-blue-300"
                              : "bg-zinc-700/40 text-zinc-400"
                      }`}
                    >
                      {statusLabel[j.status]}
                    </span>
                    {j.status !== "rendering" && (
                      <button
                        type="button"
                        onClick={() => onRemoveJob(j.id)}
                        className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
                        aria-label={`Remove ${j.name}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                  {(j.status === "rendering" || j.status === "queued") && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-blue-500 transition-all"
                        style={{ width: `${Math.round(j.progress * 100)}%` }}
                      />
                    </div>
                  )}
                  {j.status === "error" && j.error && (
                    <p className="mt-1 text-[10px] text-red-300">{j.error}</p>
                  )}
                  {j.status === "done" && j.url && (
                    <>
                      <a
                        href={j.url}
                        download={`${j.name.replace(/[^\w\- ]+/g, "").trim() || "clipmint"}.${j.format === "gif" ? "gif" : j.format === "wav" ? "wav" : "mp4"}`}
                        className="mt-1.5 inline-block rounded-lg bg-green-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-green-600"
                      >
                        Download {j.format === "gif" ? "GIF" : j.format === "wav" ? "WAV" : "MP4"}
                      </a>
                      {j.format === "gif" && typeof j.gifBytes === "number" && (
                        <span className="ml-2 text-[10px] tabular-nums text-zinc-500">
                          {formatBytes(j.gifBytes)}
                        </span>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
