"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Asset } from "./types";
import { formatTimecode } from "./types";

/** Time accessor the Editor uses for the I/O keyboard shortcuts. */
export interface SourceTimeApi {
  getTime: () => number;
}

interface SourceMonitorProps {
  asset: Asset | null;
  sourceIn: number | null;
  sourceOut: number | null;
  onSetIn: (t: number) => void;
  onSetOut: (t: number) => void;
  onClearMarks: () => void;
  onInsert: (asset: Asset, inPt: number | null, outPt: number | null) => void;
  onOverwrite: (asset: Asset, inPt: number | null, outPt: number | null) => void;
  /** Filled with { getTime } so Editor's I/O shortcuts can read the source playhead. */
  apiRef: React.MutableRefObject<SourceTimeApi | null>;
}

const BTN =
  "rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40";

export default function SourceMonitor({
  asset,
  sourceIn,
  sourceOut,
  onSetIn,
  onSetOut,
  onClearMarks,
  onInsert,
  onOverwrite,
  apiRef,
}: SourceMonitorProps) {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const timeRef = useRef(0);
  const rafRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);

  const isVideo = asset?.kind === "video";
  const isAudio = asset?.kind === "audio";
  const isImage = asset?.kind === "image";
  const dur = asset ? (isImage ? 5 : Math.max(0.1, asset.duration)) : 0;

  // Reset on asset change.
  useEffect(() => {
    timeRef.current = 0;
    setTime(0);
    setPlaying(false);
  }, [asset?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    apiRef.current = { getTime: () => timeRef.current };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  const tick = useCallback(() => {
    const el = mediaRef.current;
    if (el && !el.paused) {
      timeRef.current = el.currentTime;
      setTime(el.currentTime);
    }
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    if (!playing) {
      cancelAnimationFrame(rafRef.current);
      return;
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, tick]);

  const seekSource = useCallback((t: number) => {
    const c = Math.max(0, Math.min(dur, t));
    timeRef.current = c;
    setTime(c);
    const el = mediaRef.current;
    if (el && (isVideo || isAudio)) el.currentTime = c;
  }, [dur, isVideo, isAudio]);

  const togglePlay = useCallback(() => {
    const el = mediaRef.current;
    if (!asset || asset.missing || !asset.url) return;
    if (isImage) {
      setPlaying((p) => !p);
      return;
    }
    if (!el) return;
    if (el.paused) {
      if (el.currentTime >= dur - 0.05) el.currentTime = 0;
      void el.play().catch(() => undefined);
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  }, [asset, dur, isImage]);

  const scrubFromEvent = (e: React.MouseEvent, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekSource(frac * dur);
  };

  const inFrac = sourceIn != null && dur > 0 ? sourceIn / dur : 0;
  const outFrac = sourceOut != null && dur > 0 ? sourceOut / dur : 1;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* preview */}
      <div className="relative min-h-0 flex-1 bg-black">
        {!asset && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
            <span className="text-sm font-semibold text-zinc-400">Source Monitor</span>
            <span className="max-w-[240px] text-[11px] leading-relaxed text-zinc-600">
              Select media in the Project panel to preview it here, set In/Out points, then Insert or Overwrite it into the timeline.
            </span>
          </div>
        )}
        {asset?.missing && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-center">
            <span className="text-xs font-semibold text-amber-300">
              “{asset.name}” is offline — relink it in the Project panel.
            </span>
          </div>
        )}
        {asset && !asset.missing && isVideo && (
          <video
            key={asset.id}
            ref={mediaRef as React.RefObject<HTMLVideoElement>}
            src={asset.url}
            className="absolute inset-0 h-full w-full object-contain"
            preload="metadata"
            playsInline
            onTimeUpdate={(e) => {
              timeRef.current = e.currentTarget.currentTime;
              setTime(e.currentTarget.currentTime);
            }}
            onEnded={() => setPlaying(false)}
          />
        )}
        {asset && !asset.missing && isImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset.url} alt={asset.name} className="absolute inset-0 h-full w-full object-contain" draggable={false} />
        )}
        {asset && !asset.missing && isAudio && (
          <>
            <audio
              key={asset.id}
              ref={mediaRef as React.RefObject<HTMLAudioElement>}
              src={asset.url}
              preload="metadata"
              onTimeUpdate={(e) => {
                timeRef.current = e.currentTarget.currentTime;
                setTime(e.currentTarget.currentTime);
              }}
              onEnded={() => setPlaying(false)}
            />
            <div className="absolute inset-0 flex items-center px-6">
              <div className="flex h-24 w-full items-center gap-[2px]">
                {(asset.waveform ?? []).map((p, i) => (
                  <div
                    key={i}
                    className="min-w-0 flex-1 rounded-sm bg-emerald-500/70"
                    style={{ height: `${Math.max(4, p * 100)}%` }}
                  />
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* scrub bar with in/out region */}
      <div className="shrink-0 px-3 pt-2">
        <div
          className="relative h-4 cursor-pointer rounded bg-zinc-800"
          onClick={(e) => scrubFromEvent(e, e.currentTarget)}
          role="slider"
          aria-label="Source scrubber"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur)}
          aria-valuenow={Math.round(time)}
        >
          {(sourceIn != null || sourceOut != null) && (
            <div
              className="absolute inset-y-0 rounded bg-blue-600/40"
              style={{ left: `${inFrac * 100}%`, width: `${Math.max(1, (outFrac - inFrac) * 100)}%` }}
            />
          )}
          {sourceIn != null && (
            <div className="absolute inset-y-0 w-[2px] bg-blue-400" style={{ left: `${inFrac * 100}%` }} title="In point" />
          )}
          {sourceOut != null && (
            <div className="absolute inset-y-0 w-[2px] bg-blue-400" style={{ left: `${outFrac * 100}%` }} title="Out point" />
          )}
          <div
            className="absolute inset-y-0 w-[2px] bg-white"
            style={{ left: `${dur > 0 ? (time / dur) * 100 : 0}%` }}
          />
        </div>
        <div className="mt-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-zinc-400">
          <span>{formatTimecode(time)}</span>
          <span className="text-zinc-600">
            {sourceIn != null ? `In ${formatTimecode(sourceIn)}` : "In --:--:--:--"}
            {"  ·  "}
            {sourceOut != null ? `Out ${formatTimecode(sourceOut)}` : "Out --:--:--:--"}
          </span>
          <span>{formatTimecode(dur)}</span>
        </div>
      </div>

      {/* transport + edit buttons */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-zinc-800 bg-[#1b1b1e] px-3 py-2">
        <button type="button" onClick={togglePlay} disabled={!asset || asset.missing} className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-700 text-white transition hover:bg-zinc-600 disabled:opacity-40" aria-label={playing ? "Pause source" : "Play source"} title="Play / pause source">
          {playing ? (
            <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" aria-hidden><rect x="2.5" y="2" width="3.2" height="10" rx="1" /><rect x="8.3" y="2" width="3.2" height="10" rx="1" /></svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" aria-hidden><path d="M3 1.8v10.4c0 .8.9 1.3 1.6.9l8-5.2c.6-.4.6-1.4 0-1.8l-8-5.2c-.7-.4-1.6.1-1.6.9z" /></svg>
          )}
        </button>
        <button type="button" onClick={() => sourceIn != null && seekSource(sourceIn)} disabled={sourceIn == null} className={BTN} title="Go to In point">|◀ In</button>
        <button type="button" onClick={() => sourceOut != null && seekSource(sourceOut)} disabled={sourceOut == null} className={BTN} title="Go to Out point">Out ▶|</button>
        <span className="mx-1 text-zinc-700">|</span>
        <button type="button" onClick={() => onSetIn(time)} disabled={!asset || asset.missing} className={BTN} title="Mark In (I)">{"{ In"}</button>
        <button type="button" onClick={() => onSetOut(time)} disabled={!asset || asset.missing} className={BTN} title="Mark Out (O)">{"Out }"}</button>
        <button type="button" onClick={onClearMarks} disabled={sourceIn == null && sourceOut == null} className={BTN} title="Clear In/Out marks">Clear</button>
        <span className="mx-1 text-zinc-700">|</span>
        <button
          type="button"
          onClick={() => asset && onInsert(asset, sourceIn, sourceOut)}
          disabled={!asset || asset.missing}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
          title="Insert: place the marked range at the playhead (pushes nothing)"
        >
          Insert
        </button>
        <button
          type="button"
          onClick={() => asset && onOverwrite(asset, sourceIn, sourceOut)}
          disabled={!asset || asset.missing}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
          title="Overwrite: replace whatever is under the range on the target track"
        >
          Overwrite
        </button>
      </div>
    </div>
  );
}
