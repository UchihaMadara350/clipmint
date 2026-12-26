"use client";

import { useEffect, useRef, useState, useCallback } from "react";

type Channel = "master" | "r" | "g" | "b";
type Curves = Record<Channel, [number, number][]>;
type Point = [number, number];

interface RgbCurvesProps {
  value: Curves;
  onChange: (channel: Channel, pts: Point[]) => void;
  onBeginEdit: () => void; // call once when a drag interaction starts (for undo history)
}

const CHANNELS: { id: Channel; label: string; color: string; dot: string }[] = [
  { id: "master", label: "Master", color: "#ffffff", dot: "bg-zinc-300" },
  { id: "r", label: "R", color: "#ef4444", dot: "bg-red-500" },
  { id: "g", label: "G", color: "#22c55e", dot: "bg-green-500" },
  { id: "b", label: "B", color: "#3b82f6", dot: "bg-blue-500" },
];

const IDENTITY: Point[] = [
  [0, 0],
  [1, 1],
];

// Monotone-safe Catmull-Rom to bezier smoothing through points.
function pathThrough(ctx: CanvasRenderingContext2D, pts: Point[], w: number, h: number) {
  const px = (p: Point) => p[0] * w;
  const py = (p: Point) => h - p[1] * h; // y=0 at bottom
  if (pts.length === 1) {
    ctx.moveTo(px(pts[0]), py(pts[0]));
    ctx.lineTo(w, 0);
    return;
  }
  ctx.moveTo(px(pts[0]), py(pts[0]));
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = px(p1) + (px(p2) - px(p0)) / 6;
    const c1y = py(p1) + (py(p2) - py(p0)) / 6;
    const c2x = px(p2) - (px(p3) - px(p1)) / 6;
    const c2y = py(p2) - (py(p3) - py(p1)) / 6;
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, px(p2), py(p2));
  }
}

const sorted = (pts: Point[]): Point[] =>
  pts.map((p) => [...p] as Point).sort((a, b) => a[0] - b[0]);

export default function RgbCurves({ value, onChange, onBeginEdit }: RgbCurvesProps) {
  const [channel, setChannel] = useState<Channel>("master");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ idx: number; began: boolean } | null>(null);
  const channelRef = useRef(channel);
  channelRef.current = channel;
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onBeginEditRef = useRef(onBeginEdit);
  onBeginEditRef.current = onBeginEdit;

  const pts: Point[] = value[channel] && value[channel].length >= 2 ? value[channel] : IDENTITY;

  // ---- draw ----
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const css = 232;
    if (canvas.width !== css * dpr) {
      canvas.width = css * dpr;
      canvas.height = css * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = css;
    const h = css;

    // background
    ctx.fillStyle = "#0c0c0e";
    ctx.fillRect(0, 0, w, h);

    // grid at 25/50/75%
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(f * w, 0);
      ctx.lineTo(f * w, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, f * h);
      ctx.lineTo(w, f * h);
      ctx.stroke();
    }

    // identity diagonal
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // smooth curve in channel color
    const col = CHANNELS.find((c) => c.id === channelRef.current)!.color;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    pathThrough(ctx, sorted(valueRef.current[channelRef.current]), w, h);
    ctx.stroke();

    // points: white fill, channel-color ring
    for (const p of valueRef.current[channelRef.current]) {
      const x = p[0] * w;
      const y = h - p[1] * h;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = col;
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    draw();
  }, [draw, value, channel]);

  // ---- helpers ----
  const toPoint = (e: React.PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
    return [x, y];
  };

  const hitTest = (p: Point): number => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    let best = -1;
    let bestD = 10; // px tolerance
    const cur = valueRef.current[channelRef.current];
    for (let i = 0; i < cur.length; i++) {
      const x = cur[i][0] * w;
      const y = (1 - cur[i][1]) * h;
      const d = Math.hypot(p[0] * w - x, p[1] * h - y);
      if (d <= bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  const commit = (pts: Point[]) => {
    onChangeRef.current(channelRef.current, sorted(pts));
  };

  // ---- pointer handlers ----
  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return; // right-click handled via contextmenu
    const p = toPoint(e);
    const idx = hitTest(p);
    if (idx >= 0) {
      if (e.altKey) {
        // Alt+click removes a point (keep at least 2)
        const cur = valueRef.current[channelRef.current];
        if (cur.length > 2) {
          onBeginEditRef.current();
          commit(cur.filter((_, i) => i !== idx));
        }
        return;
      }
      dragRef.current = { idx, began: false };
      canvasRef.current?.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (!drag.began) {
      drag.began = true;
      onBeginEditRef.current();
    }
    const cur = valueRef.current[channelRef.current].map((p) => [...p] as Point);
    const p = toPoint(e);
    cur[drag.idx] = [Math.min(1, Math.max(0, p[0])), Math.min(1, Math.max(0, p[1]))];
    commit(cur);
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const p = toPoint(e as unknown as React.PointerEvent);
    if (hitTest(p) >= 0) return; // clicked on an existing point
    onBeginEditRef.current();
    const cur = valueRef.current[channelRef.current];
    commit([...cur, p]);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const p = toPoint(e as unknown as React.PointerEvent);
    const idx = hitTest(p);
    if (idx >= 0) {
      const cur = valueRef.current[channelRef.current];
      if (cur.length > 2) {
        onBeginEditRef.current();
        commit(cur.filter((_, i) => i !== idx));
      }
    }
  };

  const handleReset = () => {
    onBeginEditRef.current();
    onChangeRef.current(channel, [ ...IDENTITY.map((p) => [...p] as Point) ]);
  };

  const curChannel = CHANNELS.find((c) => c.id === channel)!;

  return (
    <div className="border border-zinc-800 bg-zinc-900/60 rounded-xl p-2.5">
      {/* channel tabs + reset */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex gap-1">
          {CHANNELS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setChannel(c.id)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] transition-colors ${
                channel === c.id
                  ? "bg-zinc-700 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${c.dot}`} />
              {c.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="text-[11px] text-zinc-400 hover:text-zinc-200 px-2 py-1 rounded-md hover:bg-zinc-800 transition-colors"
        >
          Reset
        </button>
      </div>

      <canvas
        ref={canvasRef}
        style={{ width: 232, height: 232 }}
        className="rounded-lg cursor-crosshair touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />

      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-[11px] text-zinc-500">
          {curChannel.label} · {pts.length} point{pts.length === 1 ? "" : "s"}
        </span>
        <span className="text-[11px] text-zinc-600">dbl-click add · alt-click remove</span>
      </div>
    </div>
  );
}
