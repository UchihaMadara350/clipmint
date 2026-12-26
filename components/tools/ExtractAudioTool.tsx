"use client";

import { useRef, useState } from "react";
import { baseName, clampRange, encodeWav, formatClock, wavByteSize } from "@/lib/tools";
import { formatBytes } from "@/components/editor/gifExporter";

interface Loaded {
  name: string;
  channels: Float32Array[];
  sampleRate: number;
  duration: number;
}

const btn =
  "rounded-2xl bg-rose-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-rose-200 transition hover:bg-rose-700 disabled:opacity-40";
const input =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-200";

export default function ExtractAudioTool() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState("0");
  const [end, setEnd] = useState("");
  const [mono, setMono] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const bytes = await file.arrayBuffer();
      // decodeAudioData needs a context; an OfflineAudioContext avoids
      // autoplay-policy prompts and decodes at a fixed rate.
      const ctx = new OfflineAudioContext(2, 1, 48000);
      let buffer: AudioBuffer;
      try {
        buffer = await ctx.decodeAudioData(bytes);
      } catch {
        throw new Error(
          "Your browser could not decode audio from that file. It may have no audio track, or use a codec the browser cannot read (some MKV/AVI files). MP4, MOV, WebM, MP3 and WAV usually work.",
        );
      }
      if (buffer.duration <= 0 || buffer.numberOfChannels === 0) {
        throw new Error("That file does not seem to contain any audio.");
      }
      const channels: Float32Array[] = [];
      for (let ch = 0; ch < Math.min(2, buffer.numberOfChannels); ch++) {
        channels.push(buffer.getChannelData(ch).slice());
      }
      setLoaded({
        name: file.name,
        channels,
        sampleRate: buffer.sampleRate,
        duration: buffer.duration,
      });
      setStart("0");
      setEnd("");
    } catch (e) {
      setLoaded(null);
      setError(e instanceof Error ? e.message : "Could not read that file.");
    } finally {
      setBusy(false);
    }
  };

  const range = loaded
    ? clampRange(parseFloat(start) || 0, end.trim() === "" ? loaded.duration : parseFloat(end) || 0, loaded.duration)
    : null;
  const outChannels = loaded ? (mono ? 1 : Math.min(2, loaded.channels.length)) : 2;

  const download = () => {
    if (!loaded || !range) return;
    try {
      const bytes = encodeWav(loaded.channels, loaded.sampleRate, {
        startSec: range.start,
        endSec: range.end,
        mono,
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${baseName(loaded.name)}-audio.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed.");
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div
        role="button"
        tabIndex={0}
        aria-label="Choose a video or audio file"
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
          if (f) void load(f);
        }}
        className={`cursor-pointer rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
          dragOver ? "border-rose-500 bg-rose-50" : "border-slate-300 hover:border-rose-400 hover:bg-rose-50/50"
        }`}
      >
        <p className="text-base font-bold text-slate-900">
          {busy ? "Reading audio…" : "Drop a video here, or click to choose"}
        </p>
        <p className="mt-1 text-sm text-slate-500">
          MP4, MOV, WebM or audio files. The file never leaves your device.
        </p>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void load(f);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {loaded && range && (
        <div className="mt-6">
          <p className="text-sm font-semibold text-slate-900">{loaded.name}</p>
          <p className="mt-1 text-sm tabular-nums text-slate-500">
            {formatClock(loaded.duration)} long · {loaded.channels.length === 1 ? "mono" : "stereo"} ·{" "}
            {loaded.sampleRate.toLocaleString()} Hz
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                From (seconds)
              </span>
              <input type="number" min={0} step={0.5} value={start} onChange={(e) => setStart(e.target.value)} className={input} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                To (seconds, blank = end)
              </span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={end}
                placeholder={loaded.duration.toFixed(1)}
                onChange={(e) => setEnd(e.target.value)}
                className={input}
              />
            </label>
            <label className="flex items-end gap-2 pb-2">
              <input type="checkbox" checked={mono} onChange={(e) => setMono(e.target.checked)} className="h-4 w-4 accent-rose-600" />
              <span className="text-sm font-medium text-slate-700">Mono (half the size)</span>
            </label>
          </div>
          <p className="mt-3 text-sm tabular-nums text-slate-500">
            Extracting {formatClock(range.start)} – {formatClock(range.end)} (
            {(range.end - range.start).toFixed(1)}s) · WAV, about{" "}
            {formatBytes(wavByteSize(range.end - range.start, loaded.sampleRate, outChannels))}
          </p>
          <button type="button" onClick={download} disabled={busy} className={`${btn} mt-4`}>
            Download WAV audio
          </button>
        </div>
      )}
    </div>
  );
}
