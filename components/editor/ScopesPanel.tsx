"use client";

import { useEffect, useRef } from "react";

interface ScopesPanelProps {
  /** Returns the program-monitor canvas to sample from. */
  getCanvas: () => HTMLCanvasElement | null;
  /** Run the sampling loop only while the panel is visible. */
  active: boolean;
}

const SAMPLE_W = 160;
const SAMPLE_H = 90;

/** Live color scopes driven by the program monitor output. */
export default function ScopesPanel({ getCanvas, active }: ScopesPanelProps) {
  const histRef = useRef<HTMLCanvasElement>(null);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const vecRef = useRef<HTMLCanvasElement>(null);
  const sampleRef = useRef<HTMLCanvasElement | null>(null);
  const getCanvasRef = useRef(getCanvas);
  getCanvasRef.current = getCanvas;

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 180) return; // ~5fps is plenty for scopes
      last = now;
      const src = getCanvasRef.current();
      if (!src || src.width === 0) return;
      let sample = sampleRef.current;
      if (!sample) {
        sample = document.createElement("canvas");
        sample.width = SAMPLE_W;
        sample.height = SAMPLE_H;
        sampleRef.current = sample;
      }
      const sctx = sample.getContext("2d", { willReadFrequently: true });
      if (!sctx) return;
      sctx.drawImage(src, 0, 0, SAMPLE_W, SAMPLE_H);
      let img: ImageData;
      try {
        img = sctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
      } catch {
        return;
      }
      drawHistogram(img);
      drawWaveform(img);
      drawVectorscope(img);
    };

    const drawHistogram = (img: ImageData) => {
      const c = histRef.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const W = c.width;
      const H = c.height;
      const bins = 64;
      const r = new Float32Array(bins);
      const g = new Float32Array(bins);
      const b = new Float32Array(bins);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        r[(d[i] * bins) >> 8]++;
        g[(d[i + 1] * bins) >> 8]++;
        b[(d[i + 2] * bins) >> 8]++;
      }
      let peak = 1;
      for (let i = 0; i < bins; i++) peak = Math.max(peak, r[i], g[i], b[i]);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#0c0c0e";
      ctx.fillRect(0, 0, W, H);
      const chans: [Float32Array, string][] = [
        [r, "rgba(248,113,113,0.85)"],
        [g, "rgba(74,222,128,0.85)"],
        [b, "rgba(96,165,250,0.85)"],
      ];
      for (const [ch, col] of chans) {
        ctx.beginPath();
        ctx.moveTo(0, H);
        for (let i = 0; i < bins; i++) {
          const x = (i / (bins - 1)) * W;
          ctx.lineTo(x, H - (ch[i] / peak) * (H - 6));
        }
        ctx.lineTo(W, H);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    };

    const drawWaveform = (img: ImageData) => {
      const c = waveRef.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const W = c.width;
      const H = c.height;
      const d = img.data;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#0c0c0e";
      ctx.fillRect(0, 0, W, H);
      // IRE gridlines.
      ctx.strokeStyle = "#26262b";
      ctx.lineWidth = 1;
      for (const f of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(0, H * f);
        ctx.lineTo(W, H * f);
        ctx.stroke();
      }
      // Per-column min/max luma.
      ctx.fillStyle = "rgba(226,232,240,0.9)";
      for (let x = 0; x < SAMPLE_W; x++) {
        let mn = 255;
        let mx = 0;
        for (let y = 0; y < SAMPLE_H; y++) {
          const i = (y * SAMPLE_W + x) * 4;
          const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (luma < mn) mn = luma;
          if (luma > mx) mx = luma;
        }
        const px = (x / SAMPLE_W) * W;
        const y1 = H - (mx / 255) * H;
        const y2 = H - (mn / 255) * H;
        ctx.fillRect(px, y1, Math.max(1, W / SAMPLE_W), Math.max(1, y2 - y1));
      }
    };

    const drawVectorscope = (img: ImageData) => {
      const c = vecRef.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const W = c.width;
      const H = c.height;
      const cx = W / 2;
      const cy = H / 2;
      const R = Math.min(W, H) / 2 - 4;
      const acc = new Float32Array(W * H);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b - 128;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b - 128;
        const px = Math.round(cx + (cb / 112) * R);
        const py = Math.round(cy - (cr / 112) * R);
        if (px >= 0 && px < W && py >= 0 && py < H) acc[py * W + px] += 1;
      }
      const out = ctx.createImageData(W, H);
      const od = out.data;
      for (let i = 0; i < acc.length; i++) {
        const v = Math.min(1, acc[i] / 24);
        if (v <= 0) continue;
        const j = i * 4;
        od[j] = Math.round(120 * v + 20);
        od[j + 1] = Math.round(200 * v + 20);
        od[j + 2] = Math.round(120 * v + 20);
        od[j + 3] = Math.round(255 * Math.min(1, v * 3));
      }
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#0c0c0e";
      ctx.fillRect(0, 0, W, H);
      ctx.putImageData(out, 0, 0);
      // Graticule.
      ctx.strokeStyle = "#3a3a40";
      ctx.lineWidth = 1;
      for (const f of [0.25, 0.5, 0.75, 1]) {
        ctx.beginPath();
        ctx.arc(cx, cy, R * f, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.stroke();
      // Skin-tone line (upper-left diagonal).
      ctx.strokeStyle = "#52525b";
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - R * 0.55, cy - R * 0.83);
      ctx.stroke();
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const label = "mb-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400";
  return (
    <div className="scrollbar-thin -mr-1 max-h-full overflow-y-auto pr-1">
      <p className="mb-2 text-[11px] leading-relaxed text-zinc-500">
        Live scopes from the program monitor — update while you play or scrub.
      </p>
      <p className={label}>Histogram</p>
      <canvas ref={histRef} width={264} height={96} className="mb-3 w-full rounded-lg border border-zinc-800" />
      <p className={label}>Waveform</p>
      <canvas ref={waveRef} width={264} height={96} className="mb-3 w-full rounded-lg border border-zinc-800" />
      <p className={label}>Vectorscope</p>
      <canvas ref={vecRef} width={200} height={200} className="mx-auto block rounded-lg border border-zinc-800" />
      <p className="mt-2 text-[10px] leading-relaxed text-zinc-600">
        Histogram: red/green/blue channel levels. Waveform: brightness top
        (white) to bottom (black). Vectorscope: color saturation from center —
        skin tones sit on the diagonal line.
      </p>
    </div>
  );
}
