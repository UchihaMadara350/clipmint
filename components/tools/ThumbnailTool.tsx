"use client";

import { useEffect, useRef, useState } from "react";
import { baseName, coverCropRect, formatClock } from "@/lib/tools";

const SIZES = [
  { id: "native", label: "Native size (full frame)", width: 0, height: 0 },
  { id: "yt", label: "YouTube thumbnail — 1280 × 720", width: 1280, height: 720 },
  { id: "shorts", label: "Shorts / Reels cover — 1080 × 1920", width: 1080, height: 1920 },
  { id: "square", label: "Square — 1080 × 1080", width: 1080, height: 1080 },
] as const;

const btn =
  "rounded-2xl bg-rose-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-rose-200 transition hover:bg-rose-700 disabled:opacity-40";
const sel =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-200";

export default function ThumbnailTool() {
  const [name, setName] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [sizeId, setSizeId] = useState<string>("yt");
  const [format, setFormat] = useState<"png" | "jpeg">("jpeg");
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const urlRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const load = (file: File) => {
    setError(null);
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(file);
    urlRef.current = url;
    setName(file.name);
    const v = videoRef.current;
    if (v) {
      v.src = url;
      v.load();
    }
  };

  const seek = (t: number) => {
    const v = videoRef.current;
    if (!v || !isFinite(v.duration)) return;
    const clamped = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.05));
    v.currentTime = clamped;
    setTime(clamped);
  };

  const capture = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) {
      setError("Load a video and let the first frame appear before capturing.");
      return;
    }
    const size = SIZES.find((s) => s.id === sizeId) ?? SIZES[0];
    const outW = size.width || v.videoWidth;
    const outH = size.height || v.videoHeight;
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("Could not create an image canvas in this browser.");
      return;
    }
    const { sx, sy, sw, sh } = coverCropRect(v.videoWidth, v.videoHeight, outW, outH);
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, outW, outH);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError("Capture failed — try pausing on a different frame.");
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${baseName(name ?? "video")}-thumbnail.${format === "png" ? "png" : "jpg"}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      format === "png" ? "image/png" : "image/jpeg",
      0.92,
    );
  };

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div
        role="button"
        tabIndex={0}
        aria-label="Choose a video file"
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") fileRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) load(f);
        }}
        className={`cursor-pointer rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
          dragOver ? "border-rose-500 bg-rose-50" : "border-slate-300 hover:border-rose-400 hover:bg-rose-50/50"
        }`}
      >
        <p className="text-base font-bold text-slate-900">Drop a video here, or click to choose</p>
        <p className="mt-1 text-sm text-slate-500">
          MP4, MOV or WebM. The file never leaves your device.
        </p>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) load(f);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className={name ? "mt-6" : "hidden"}>
        {name && <p className="mb-3 text-sm font-semibold text-slate-900">{name}</p>}
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          className="max-h-[420px] w-full rounded-2xl bg-black"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDuration(isFinite(v.duration) ? v.duration : 0);
            seek(Math.min(1, (v.duration || 2) / 2));
          }}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onError={() =>
            setError("Your browser could not play that video file. MP4, MOV and WebM usually work.")
          }
        />
        <div className="mt-4">
          <label className="mb-1 flex justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Frame</span>
            <span className="tabular-nums normal-case">
              {formatClock(time)} / {formatClock(duration)}
            </span>
          </label>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, duration)}
            step={0.05}
            value={time}
            onChange={(e) => seek(parseFloat(e.target.value))}
            className="w-full accent-rose-600"
            aria-label="Scrub to a frame"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            {[-1, -0.1, 0.1, 1].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => seek(time + d)}
                className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200"
              >
                {d > 0 ? `+${d}s` : `${d}s`}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Size</span>
            <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} className={sel}>
              {SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Format</span>
            <select value={format} onChange={(e) => setFormat(e.target.value as "png" | "jpeg")} className={sel}>
              <option value="jpeg">JPG — smaller file</option>
              <option value="png">PNG — lossless</option>
            </select>
          </label>
        </div>
        <p className="mt-3 text-sm text-slate-500">
          Sizes other than native are center-cropped to fill the frame — never stretched.
        </p>
        <button type="button" onClick={capture} className={`${btn} mt-4`}>
          Download thumbnail
        </button>
      </div>
    </div>
  );
}
