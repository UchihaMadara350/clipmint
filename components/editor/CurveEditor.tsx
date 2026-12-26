"use client";

import { useRef, useState } from "react";
import type { Keyframe } from "./types";
import { evalKfs } from "./types";
import { EASE_MODES, type EaseMode } from "./anim";

const W = 400;
const H = 150;
const PAD = 12;

interface CurveEditorProps {
  label: string;
  kfs: Keyframe[];
  base: number;
  min: number;
  max: number;
  duration: number;
  /** Continuous drag updates (no history). */
  onLive: (kfs: Keyframe[]) => void;
  /** Discrete structural changes (history). */
  onEdit: (kfs: Keyframe[]) => void;
  onBeginEdit: () => void;
}

/** Mini value-over-time graph editor with draggable bezier handles. */
export default function CurveEditor({
  label,
  kfs,
  base,
  min,
  max,
  duration,
  onLive,
  onEdit,
  onBeginEdit,
}: CurveEditorProps) {
  const [sel, setSel] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{
    kind: "kf" | "c1" | "c2";
    index: number;
    tMin: number;
    tMax: number;
  } | null>(null);

  const dur = Math.max(0.05, duration);
  const sorted = [...kfs].sort((a, b) => a.t - b.t);
  const X = (t: number) =>
    PAD + (Math.max(0, Math.min(dur, t)) / dur) * (W - PAD * 2);
  const Y = (v: number) => {
    const p =
      (Math.max(min, Math.min(max, v)) - min) / Math.max(1e-9, max - min);
    return H - PAD - p * (H - PAD * 2);
  };
  const toTime = (clientX: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return 0;
    const x = ((clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(dur, ((x - PAD) / (W - PAD * 2)) * dur));
  };
  const toVal = (clientY: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return base;
    const y = ((clientY - r.top) / r.height) * H;
    const p = (H - PAD - y) / (H - PAD * 2);
    return min + Math.max(0, Math.min(1, p)) * (max - min);
  };

  let d = "";
  const N = 120;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * dur;
    const v = evalKfs(sorted, base, t);
    d += `${i === 0 ? "M" : "L"}${X(t).toFixed(1)},${Y(v).toFixed(1)} `;
  }

  const commit = (next: Keyframe[], live: boolean) => {
    const s = [...next].sort((a, b) => a.t - b.t);
    if (live) onLive(s);
    else onEdit(s);
  };

  const onMove = (e: React.PointerEvent) => {
    const dr = dragRef.current;
    if (!dr) return;
    const t = Math.max(dr.tMin, Math.min(dr.tMax, toTime(e.clientX)));
    const v = toVal(e.clientY);
    const next = sorted.map((k) => ({ ...k }));
    if (dr.kind === "kf") {
      next[dr.index] = { ...next[dr.index], t, v };
    } else {
      const k = next[dr.index];
      const nxt = next[dr.index + 1];
      if (!nxt) return;
      const dt = Math.max(1e-6, nxt.t - k.t);
      const c = Math.max(0, Math.min(1, (t - k.t) / dt));
      next[dr.index] = {
        ...k,
        ease: "bezier",
        c1: dr.kind === "c1" ? c : (k.c1 ?? 0.42),
        c2: dr.kind === "c2" ? c : (k.c2 ?? 0.58),
      };
    }
    commit(next, true);
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const addAt = (t: number) => {
    onBeginEdit();
    commit([...sorted, { t, v: evalKfs(sorted, base, t) }], false);
  };

  const selKf = sel !== null ? sorted[sel] : null;
  const selNext = sel !== null ? sorted[sel + 1] : null;

  const setEase = (ease: EaseMode) => {
    if (sel === null || !selKf) return;
    const next = sorted.map((k, i) => (i === sel ? { ...k, ease } : k));
    commit(next, false);
  };

  const deleteSel = () => {
    if (sel === null) return;
    const next = sorted.filter((_, i) => i !== sel);
    setSel(null);
    commit(next, false);
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] font-bold text-zinc-300">{label}</span>
        <span className="text-[10px] tabular-nums text-zinc-600">
          {sorted.length} keyframe{sorted.length === 1 ? "" : "s"} · double-click to add
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="h-32 w-full cursor-crosshair touch-none select-none rounded bg-[#101013]"
        onPointerMove={onMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onDoubleClick={(e) => {
          if ((e.target as Element).closest("[data-kf]")) return;
          addAt(toTime(e.clientX));
        }}
      >
        {/* gridlines */}
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={PAD}
            x2={W - PAD}
            y1={PAD + f * (H - PAD * 2)}
            y2={PAD + f * (H - PAD * 2)}
            stroke="#26262b"
            strokeWidth="1"
          />
        ))}
        <path d={d} fill="none" stroke="#3b82f6" strokeWidth="2" />
        {/* bezier handles for the selected keyframe */}
        {selKf && selKf.ease === "bezier" && selNext && sel !== null && (
          <g>
            {(
              [
                { kind: "c1", c: selKf.c1 ?? 0.42, v: selKf.v },
                { kind: "c2", c: selKf.c2 ?? 0.58, v: selNext.v },
              ] as const
            ).map(({ kind, c, v }) => {
              const dt = Math.max(1e-6, selNext.t - selKf.t);
              const hx = X(selKf.t + c * dt);
              const hy = Y(v);
              return (
                <g key={kind}>
                  <line
                    x1={X(selKf.t)}
                    y1={Y(selKf.v)}
                    x2={hx}
                    y2={hy}
                    stroke="#f59e0b"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                  <circle
                    cx={hx}
                    cy={hy}
                    r="5"
                    fill="#f59e0b"
                    className="cursor-ew-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onBeginEdit();
                      dragRef.current = { kind, index: sel, tMin: 0, tMax: dur };
                    }}
                  />
                </g>
              );
            })}
          </g>
        )}
        {/* keyframe diamonds */}
        {sorted.map((k, i) => (
          <g
            key={i}
            data-kf={i}
            transform={`translate(${X(k.t)},${Y(k.v)})`}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              onBeginEdit();
              dragRef.current = {
                kind: "kf",
                index: i,
                tMin: i > 0 ? sorted[i - 1].t : 0,
                tMax: i < sorted.length - 1 ? sorted[i + 1].t : dur,
              };
              setSel(i);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              const next = sorted.filter((_, j) => j !== i);
              setSel(null);
              commit(next, false);
            }}
            className="cursor-move"
          >
            <rect
              x="-6"
              y="-6"
              width="12"
              height="12"
              transform="rotate(45)"
              fill={sel === i ? "#f59e0b" : "#3b82f6"}
              stroke="#0b0b0d"
              strokeWidth="1.5"
            />
          </g>
        ))}
      </svg>
      <div className="mt-1.5 flex items-center gap-1">
        <span className="mr-1 text-[10px] uppercase tracking-wide text-zinc-500">
          {selKf ? `KF ${(sel ?? 0) + 1}` : "Select a diamond"}
        </span>
        {EASE_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            disabled={selKf === null}
            onClick={() => setEase(m.id)}
            title={m.label}
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition disabled:opacity-30 ${
              selKf?.ease === m.id ||
              (m.id === "linear" && selKf && !selKf.ease)
                ? "bg-blue-600 text-white"
                : "bg-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {m.label}
          </button>
        ))}
        <button
          type="button"
          disabled={selKf === null}
          onClick={deleteSel}
          title="Delete selected keyframe"
          className="ml-auto rounded px-1.5 py-0.5 text-[10px] font-semibold text-red-400 hover:bg-red-950 disabled:opacity-30"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
