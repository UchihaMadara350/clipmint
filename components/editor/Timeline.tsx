"use client";

import { useEffect, useRef, useState } from "react";
import type {
  Asset,
  BusId,
  Clip,
  ClipTransition,
  EffectType,
  Marker,
  MixerState,
  ResolvedClip,
  TrackId,
  TrackVis,
  TransitionType,
} from "./types";
import {
  TRACK_ORDER,
  EFFECT_DEFS,
  busForTrack,
  clipDuration,
  formatTime,
  isVideoTrack,
  previousAdjacent,
  snapTime,
} from "./types";
import { clampClipSpeed, mayFollowPlayhead } from "./ui5";

export type Tool = "select" | "razor";

interface TimelineProps {
  items: ResolvedClip[];
  clips: Clip[];
  total: number;
  pxPerSec: number;
  selectedId: string | null;
  playheadRef: React.RefObject<HTMLDivElement | null>;
  timeRef: React.RefObject<number>;
  playing: boolean;
  markers: Marker[];
  transitions: ClipTransition[];
  trackVis: TrackVis;
  mixer: MixerState;
  tool: Tool;
  snapOn: boolean;
  onSeek: (t: number) => void;
  onSelect: (id: string | null) => void;
  onMoveClip: (id: string, start: number, track: TrackId) => boolean;
  onTrimEdge: (id: string, edge: "in" | "out", edgeTime: number) => void;
  onRazorClip: (id: string, t: number) => void;
  onApplyEffect: (clipId: string, type: EffectType) => void;
  onBinDrop: (assetId: string, track: TrackId, t: number) => void;
  onTransitionDrop: (clipId: string, type: TransitionType) => void;
  onToggleLock: (t: TrackId) => void;
  onToggleVisible: (t: TrackId) => void;
  onToggleTrackSolo: (t: TrackId) => void;
  onToggleBusMute: (b: BusId) => void;
  onToggleBusSolo: (b: BusId) => void;
  onMarkerDelete: (id: string) => void;
  onEditStart: () => void;
  /** Double-clicked a nest clip: open its sequence. */
  onOpenNest: (clipId: string) => void;
  /** Clip context menu actions. */
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  canPaste: boolean;
  onDeleteClip: (id: string) => void;
  onRippleDelete: () => void;
  onNest: () => void;
  onSetSpeed: (clipId: string, speed: number) => void;
  onAutoReframe: (clipId: string, target: "9:16" | "1:1") => void;
  onStabilize: (clipId: string) => void;
}

const TRACK_H: Record<TrackId, number> = { V3: 64, V2: 64, V1: 64, A1: 46, A2: 46 };
const HEADER_W = 132;

const CLIP_BG: Record<Clip["kind"], string> = {
  video: "bg-[#33507e]",
  audio: "bg-[#2c6e52]",
  image: "bg-[#5d4a86]",
  text: "bg-[#8a5a28]",
  adjustment: "bg-[#6d4fa3]",
};

function tickStep(pxPerSec: number): number {
  if (pxPerSec >= 120) return 1;
  if (pxPerSec >= 60) return 2;
  if (pxPerSec >= 25) return 5;
  if (pxPerSec >= 10) return 10;
  return 30;
}

function Waveform({ item, width, tall }: { item: ResolvedClip; width: number; tall?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const peaks = item.asset?.waveform;
    if (!canvas || !peaks || peaks.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = Math.max(8, Math.floor(width));
    const H = tall ? 34 : 22;
    canvas.width = W;
    canvas.height = H;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    const srcDur = item.clip.out - item.clip.in;
    const assetDur = item.asset?.duration ?? srcDur;
    for (let x = 0; x < W; x++) {
      const srcT = item.clip.in + (x / W) * srcDur;
      const pi = Math.min(
        peaks.length - 1,
        Math.max(0, Math.floor((srcT / assetDur) * peaks.length)),
      );
      const h = Math.max(1, peaks[pi] * (H - 4));
      ctx.fillRect(x, (H - h) / 2, 1, h);
    }
  }, [item, width, tall]);
  if (!item.asset?.waveform) return null;
  return (
    <canvas
      ref={ref}
      className={`pointer-events-none absolute inset-x-1 bottom-1 ${tall ? "h-[34px]" : "h-[22px]"}`}
      aria-hidden
    />
  );
}

function ClipBlock(props: {
  item: ResolvedClip;
  pxPerSec: number;
  selected: boolean;
  tool: Tool;
  timeRef: React.RefObject<number>;
  trackVis: TrackVis;
  snapOn: boolean;
  items: ResolvedClip[];
  markers: Marker[];
  onSelect: (id: string) => void;
  onMoveClip: (id: string, start: number, track: TrackId) => boolean;
  onTrimEdge: (id: string, edge: "in" | "out", edgeTime: number) => void;
  onRazorClip: (id: string, t: number) => void;
  onApplyEffect: (clipId: string, type: EffectType) => void;
  onEditStart: () => void;
  onOpenNest: (clipId: string) => void;
  onContextMenuClip: (e: React.MouseEvent, clipId: string) => void;
}) {
  const {
    item, pxPerSec, selected, tool, trackVis, snapOn,
    onSelect, onMoveClip, onTrimEdge, onRazorClip, onApplyEffect, onEditStart, onOpenNest,
    onContextMenuClip,
  } = props;
  const { clip, asset } = item;
  const dur = item.end - item.start;
  const width = Math.max(12, dur * pxPerSec);
  const locked = trackVis[clip.track].locked;

  const xToTime = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left) / pxPerSec);
  };

  const beginBodyDrag = (e: React.PointerEvent) => {
    if (e.button !== 0 || locked) return;
    e.preventDefault();
    onSelect(clip.id);
    if (tool === "razor") {
      const trackEl = (e.currentTarget as HTMLElement).closest("[data-trackrow]") as HTMLElement | null;
      const t = trackEl ? xToTime(e.clientX, trackEl) : item.start;
      onRazorClip(clip.id, t);
      return;
    }
    onEditStart();
    const startX = e.clientX;
    const origStart = clip.start;
    const origTrack = clip.track;
    const durC = dur;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    let lastValid = { start: origStart, track: origTrack };

    const candidates = () => {
      const c: number[] = [];
      for (const it of props.items) {
        if (it.clip.id === clip.id) continue;
        c.push(it.start, it.end);
      }
      for (const m of props.markers) c.push(m.time);
      c.push(props.timeRef.current);
      return c;
    };

    const move = (ev: PointerEvent) => {
      const dSec = (ev.clientX - startX) / pxPerSec;
      let ns = Math.max(0, origStart + dSec);
      let nt = origTrack;
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-track]");
      if (under) {
        const t = under.getAttribute("data-track") as TrackId;
        const okTrack =
          (isVideoTrack(t) && clip.kind !== "audio") ||
          (!isVideoTrack(t) && clip.kind === "audio");
        if (okTrack && !trackVis[t].locked) nt = t;
      }
      if (snapOn) {
        const cands = candidates();
        const s1 = snapTime(cands, ns, pxPerSec);
        if (s1 !== null) ns = Math.max(0, s1);
        else {
          const s2 = snapTime(cands, ns + durC, pxPerSec);
          if (s2 !== null) ns = Math.max(0, s2 - durC);
        }
      }
      if (onMoveClip(clip.id, ns, nt)) lastValid = { start: ns, track: nt };
      else onMoveClip(clip.id, lastValid.start, lastValid.track);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const beginTrim = (e: React.PointerEvent, edge: "in" | "out") => {
    if (locked) return;
    e.stopPropagation();
    e.preventDefault();
    onEditStart();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const origEdge = edge === "in" ? item.start : item.end;
    const startX = e.clientX;
    const move = (ev: PointerEvent) => {
      const dSec = (ev.clientX - startX) / pxPerSec;
      onTrimEdge(clip.id, edge, Math.max(0, origEdge + dSec));
    };
    const up = () => window.removeEventListener("pointermove", move);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const label = clip.kind === "text" ? (clip.text?.text.split("\n")[0] ?? "Text") : clip.name;

  return (
    <div
      onPointerDown={beginBodyDrag}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(clip.id);
      }}
      onDoubleClick={(e) => {
        if (clip.nestId) {
          e.stopPropagation();
          onOpenNest(clip.id);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect(clip.id);
        onContextMenuClip(e, clip.id);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const fx = e.dataTransfer.getData("clipmint/effect") as EffectType;
        if (fx) onApplyEffect(clip.id, fx);
      }}
      title={`${label} — drag to move, drag edges to trim`}
      className={`absolute top-[3px] cursor-grab overflow-hidden rounded-md border transition active:cursor-grabbing ${
        selected ? "border-blue-400 shadow-[0_0_0_2px_rgba(59,130,246,0.45)]" : "border-black/50 hover:border-zinc-400"
      } ${CLIP_BG[clip.kind]} ${tool === "razor" ? "cursor-crosshair" : ""}`}
      style={{ left: item.start * pxPerSec, width, height: TRACK_H[clip.track] - 6 }}
    >
      {clip.kind === "video" && asset && asset.filmstrip.length > 0 && (
        <div className="pointer-events-none absolute inset-0 flex opacity-45">
          {asset.filmstrip.map((f, k) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={k} src={f} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover" />
          ))}
        </div>
      )}
      {clip.kind === "image" && asset?.thumb && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={asset.thumb} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45" />
      )}
      {clip.nestId && (
        <span className="pointer-events-none absolute left-1 top-1 rounded bg-purple-600/90 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-white">
          Nest
        </span>
      )}
      {(!asset || asset.missing) && !clip.nestId && clip.kind !== "text" && clip.kind !== "adjustment" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-red-950/70">
          <span className="px-1 text-[9px] font-bold text-red-300">OFFLINE</span>
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/45" />
      <div className="pointer-events-none absolute inset-x-1 top-[2px] truncate text-[10px] font-semibold text-white">
        {label}
      </div>
      <div className="pointer-events-none absolute inset-x-1 top-[15px] text-[9px] tabular-nums text-zinc-300">
        {formatTime(dur)}
      </div>
      {(clip.kind === "audio" || clip.kind === "video") && (
        <Waveform item={item} width={width} tall={clip.kind === "audio"} />
      )}
      {clip.kind === "text" && (
        <div className="pointer-events-none absolute inset-x-1 bottom-1 truncate text-center text-[11px] font-bold text-white/90">
          {(clip.text?.text ?? "").split("\n")[0]}
        </div>
      )}
      {!locked && (
        <>
          <div
            role="slider"
            aria-label="Trim clip start"
            onPointerDown={(e) => beginTrim(e, "in")}
            className="absolute inset-y-0 left-0 w-2 cursor-ew-resize touch-none bg-blue-400/90 hover:bg-blue-300"
          />
          <div
            role="slider"
            aria-label="Trim clip end"
            onPointerDown={(e) => beginTrim(e, "out")}
            className="absolute inset-y-0 right-0 w-2 cursor-ew-resize touch-none bg-blue-400/90 hover:bg-blue-300"
          />
        </>
      )}
    </div>
  );
}

function TrackHeader({
  track,
  vis,
  mixer,
  onToggleLock,
  onToggleVisible,
  onToggleTrackSolo,
  onToggleBusMute,
  onToggleBusSolo,
}: {
  track: TrackId;
  vis: { locked: boolean; visible: boolean; solo: boolean };
  mixer: MixerState;
  onToggleLock: () => void;
  onToggleVisible: () => void;
  onToggleTrackSolo: () => void;
  onToggleBusMute: () => void;
  onToggleBusSolo: () => void;
}) {
  const isV = isVideoTrack(track);
  const bus = busForTrack(track);
  const b = mixer.buses[bus];
  const btn = (active: boolean, title: string, onClick: () => void, label: string) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={title}
      aria-pressed={active}
      className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold transition ${
        active ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200"
      }`}
    >
      {label}
    </button>
  );
  return (
    <div
      className="flex shrink-0 items-center gap-1 border-b border-r border-zinc-800 bg-[#1e1e21] px-2"
      style={{ width: HEADER_W, height: TRACK_H[track] }}
    >
      <span className="w-7 text-[11px] font-bold tabular-nums text-zinc-300">{track}</span>
      {btn(vis.locked, `Lock track ${track}`, onToggleLock, "L")}
      {isV ? (
        <>
          {btn(vis.visible, `Show/hide track ${track}`, onToggleVisible, "E")}
          {btn(vis.solo, `Solo track ${track}`, onToggleTrackSolo, "S")}
        </>
      ) : (
        <>
          {btn(b.muted, `Mute ${track}`, onToggleBusMute, "M")}
          {btn(b.solo, `Solo ${track}`, onToggleBusSolo, "S")}
        </>
      )}
    </div>
  );
}

/** Right-click context menu for timeline clips. */
function ClipContextMenu({
  x,
  y,
  clip,
  canPaste,
  onClose,
  onCut,
  onCopy,
  onPaste,
  onDeleteClip,
  onRippleDelete,
  onNest,
  onSetSpeed,
  onAutoReframe,
  onStabilize,
  onApplyEffect,
}: {
  x: number;
  y: number;
  clip: Clip;
  canPaste: boolean;
  onClose: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDeleteClip: (id: string) => void;
  onRippleDelete: () => void;
  onNest: () => void;
  onSetSpeed: (clipId: string, speed: number) => void;
  onAutoReframe: (clipId: string, target: "9:16" | "1:1") => void;
  onStabilize: (clipId: string) => void;
  onApplyEffect: (clipId: string, type: EffectType) => void;
}) {
  const [mode, setMode] = useState<"main" | "speed">("main");
  const [fxOpen, setFxOpen] = useState(false);
  const [speedVal, setSpeedVal] = useState(String(clip.speed));
  const item =
    "flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-xs text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40";
  const kbd = "ml-auto font-mono text-[10px] text-zinc-500";

  const commitSpeed = () => {
    const v = clampClipSpeed(parseFloat(speedVal));
    onSetSpeed(clip.id, v);
    onClose();
  };

  return (
    <div
      className="fixed z-50 w-56 rounded-xl border border-zinc-700 bg-[#1e1e21] p-1.5 shadow-2xl"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      role="menu"
      aria-label="Clip options"
    >
      {mode === "main" ? (
        <>
          <button type="button" role="menuitem" className={item} onClick={() => { onCut(); onClose(); }}>
            Cut <span className={kbd}>Ctrl+X</span>
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { onCopy(); onClose(); }}>
            Copy <span className={kbd}>Ctrl+C</span>
          </button>
          <button type="button" role="menuitem" className={item} disabled={!canPaste} onClick={() => { onPaste(); onClose(); }}>
            Paste at playhead <span className={kbd}>Ctrl+V</span>
          </button>
          <div className="my-1 border-t border-zinc-800" />
          <button type="button" role="menuitem" className={item} onClick={() => { onDeleteClip(clip.id); onClose(); }}>
            Delete <span className={kbd}>Del</span>
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { onRippleDelete(); onClose(); }}>
            Ripple delete <span className={kbd}>Shift+Del</span>
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { onNest(); onClose(); }}>
            Nest…
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => setMode("speed")}>
            Speed… <span className={kbd}>{clip.speed}x</span>
          </button>
          {clip.kind !== "audio" && (
            <div className="relative">
              <button
                type="button"
                role="menuitem"
                aria-haspopup="true"
                className={item}
                onClick={(e) => {
                  e.stopPropagation();
                  setFxOpen((v) => !v);
                }}
              >
                Add effect <span className={kbd}>▶</span>
              </button>
              {fxOpen && (
                <div className="absolute left-full top-0 z-50 ml-1 max-h-64 w-56 overflow-y-auto rounded-xl border border-zinc-700 bg-[#1e1e21] p-1.5 shadow-2xl">
                  {EFFECT_DEFS.map((d) => (
                    <button
                      key={d.type}
                      type="button"
                      className={item}
                      onClick={() => {
                        onApplyEffect(clip.id, d.type);
                        onClose();
                      }}
                    >
                      <span className="truncate">{d.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {clip.kind === "video" && (
            <>
              <div className="my-1 border-t border-zinc-800" />
              <button type="button" role="menuitem" className={item} onClick={() => { onAutoReframe(clip.id, "9:16"); onClose(); }}>
                Auto reframe to 9:16
              </button>
              <button type="button" role="menuitem" className={item} onClick={() => { onAutoReframe(clip.id, "1:1"); onClose(); }}>
                Auto reframe to 1:1
              </button>
              <button type="button" role="menuitem" className={item} onClick={() => { onStabilize(clip.id); onClose(); }}>
                Stabilize <span className={kbd}>Beta</span>
              </button>
            </>
          )}
        </>
      ) : (
        <div className="p-1">
          <p className="mb-1.5 px-2 text-[11px] font-semibold text-zinc-400">
            Clip speed (0.25 – 4)
          </p>
          <div className="flex items-center gap-1.5 px-1">
            <input
              value={speedVal}
              onChange={(e) => setSpeedVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitSpeed();
                if (e.key === "Escape") setMode("main");
              }}
              type="number"
              min={0.25}
              max={4}
              step={0.25}
              autoFocus
              aria-label="Clip speed"
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500"
            />
            <button type="button" onClick={commitSpeed} className="shrink-0 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500">
              Set
            </button>
          </div>
          <button type="button" className={`${item} mt-1`} onClick={() => setMode("main")}>
            ← Back
          </button>
        </div>
      )}
    </div>
  );
}

export default function Timeline(props: TimelineProps) {
  const {
    items, clips, total, pxPerSec, selectedId, playheadRef, timeRef, playing,
    markers, transitions, trackVis, mixer, tool, snapOn,
    onSeek, onSelect, onMoveClip, onTrimEdge, onRazorClip, onApplyEffect,
    onBinDrop, onTransitionDrop, onToggleLock, onToggleVisible,
    onToggleTrackSolo, onToggleBusMute, onToggleBusSolo,
    onMarkerDelete, onEditStart, onOpenNest,
    onCut, onCopy, onPaste, canPaste, onDeleteClip, onRippleDelete, onNest, onSetSpeed,
    onAutoReframe, onStabilize,
  } = props;

  const scrollRef = useRef<HTMLDivElement>(null);
  const lastManualScrollRef = useRef(0);
  const suppressScrollRef = useRef(false);
  const [menu, setMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const step = tickStep(pxPerSec);
  const ticks: number[] = [];
  for (let s = 0; s <= total + 0.001; s += step) ticks.push(s);
  const contentWidth = Math.max(total * pxPerSec + 200, 600);

  // Follow the playhead while playing — but never fight the user's own
  // scrolling: manual scrolls pause follow for 3s.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const sc = scrollRef.current;
      if (sc && mayFollowPlayhead(lastManualScrollRef.current, performance.now())) {
        const x = timeRef.current * pxPerSec;
        if (x < sc.scrollLeft + 40 || x > sc.scrollLeft + sc.clientWidth - 120) {
          suppressScrollRef.current = true;
          sc.scrollLeft = Math.max(0, x - sc.clientWidth * 0.35);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, pxPerSec, timeRef]);

  const onTimelineScroll = () => {
    if (suppressScrollRef.current) {
      suppressScrollRef.current = false;
      return;
    }
    lastManualScrollRef.current = performance.now();
  };

  const openClipMenu = (e: React.MouseEvent, clipId: string) => {
    setMenu({
      clipId,
      x: Math.min(e.clientX, window.innerWidth - 240),
      y: Math.min(e.clientY, window.innerHeight - 320),
    });
  };

  // Close the context menu on outside interactions.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  const seekFromEvent = (e: React.MouseEvent, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(total, (e.clientX - rect.left) / pxPerSec));
    onSeek(t);
  };

  const trackDrop = (track: TrackId) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const assetId = e.dataTransfer.getData("clipmint/asset");
      if (!assetId) return;
      const el = e.currentTarget as HTMLElement;
      const rect = el.getBoundingClientRect();
      const t = Math.max(0, (e.clientX - rect.left) / pxPerSec);
      onBinDrop(assetId, track, t);
    },
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      if (tool === "razor") return;
      seekFromEvent(e, e.currentTarget as HTMLElement);
      onSelect(null);
    },
  });

  const cuts = (track: TrackId) => {
    const out: { item: ResolvedClip; tr: ClipTransition | undefined }[] = [];
    for (const it of items) {
      if (it.clip.track !== track) continue;
      if (!previousAdjacent(items, it)) continue;
      out.push({ item: it, tr: transitions.find((x) => x.clipId === it.clip.id) });
    }
    return out;
  };

  return (
    <div className="flex rounded-xl border border-zinc-800 bg-[#141416]">
      {/* headers */}
      <div className="shrink-0 pt-[30px]">
        {TRACK_ORDER.map((t) => (
          <TrackHeader
            key={t}
            track={t}
            vis={trackVis[t]}
            mixer={mixer}
            onToggleLock={() => onToggleLock(t)}
            onToggleVisible={() => onToggleVisible(t)}
            onToggleTrackSolo={() => onToggleTrackSolo(t)}
            onToggleBusMute={() => onToggleBusMute(busForTrack(t))}
            onToggleBusSolo={() => onToggleBusSolo(busForTrack(t))}
          />
        ))}
      </div>
      {/* scrollable tracks */}
      <div ref={scrollRef} className="scrollbar-thin min-w-0 flex-1 overflow-x-auto" onClick={() => onSelect(null)} onScroll={onTimelineScroll}>
        <div style={{ width: contentWidth }} className="relative">
          {/* ruler */}
          <div
            className="relative h-[30px] cursor-pointer border-b border-zinc-800 bg-[#1e1e21]"
            onClick={(e) => {
              e.stopPropagation();
              seekFromEvent(e, e.currentTarget as HTMLElement);
            }}
          >
            {ticks.map((s) => (
              <div key={s} className="absolute top-0 bottom-0" style={{ left: s * pxPerSec }}>
                <div className="h-2 w-px bg-zinc-600" />
                <span className="ml-1 text-[9px] tabular-nums text-zinc-400">
                  {formatTime(s).slice(0, 5)}
                </span>
              </div>
            ))}
            {markers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSeek(m.time);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onMarkerDelete(m.id);
                }}
                title={`${m.label || "Marker"} — click to jump, double-click to delete`}
                className="absolute top-[2px] z-10 h-3 w-3 rotate-45 bg-amber-400 hover:bg-amber-300"
                style={{ left: m.time * pxPerSec - 6 }}
              />
            ))}
          </div>
          {/* tracks */}
          {TRACK_ORDER.map((track) => (
            <div
              key={track}
              data-track={track}
              data-trackrow
              {...trackDrop(track)}
              className={`relative border-b border-zinc-800/70 ${trackVis[track].locked ? "bg-black/30" : ""} ${
                isVideoTrack(track) ? "bg-[#191920]" : "bg-[#161a18]"
              }`}
              style={{ height: TRACK_H[track] }}
            >
              {items
                .filter((it) => it.clip.track === track)
                .map((it) => (
                  <ClipBlock
                    key={it.clip.id}
                    item={it}
                    pxPerSec={pxPerSec}
                    selected={it.clip.id === selectedId}
                    tool={tool}
                    timeRef={timeRef}
                    trackVis={trackVis}
                    snapOn={snapOn}
                    items={items}
                    markers={markers}
                    onSelect={onSelect}
                    onMoveClip={onMoveClip}
                    onTrimEdge={onTrimEdge}
                    onRazorClip={onRazorClip}
                    onApplyEffect={onApplyEffect}
                    onEditStart={onEditStart}
                    onOpenNest={onOpenNest}
                    onContextMenuClip={openClipMenu}
                  />
                ))}
              {/* transition badges at cuts */}
              {isVideoTrack(track) &&
                cuts(track).map(({ item, tr }) => (
                  <div
                    key={`cut-${item.clip.id}`}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const type = e.dataTransfer.getData("clipmint/transition") as TransitionType;
                      if (type) onTransitionDrop(item.clip.id, type);
                    }}
                    title={
                      tr
                        ? `Transition: ${tr.type} (${tr.duration.toFixed(1)}s) — drop another to replace`
                        : "Cut — drop a transition here"
                    }
                    className={`absolute top-1 z-10 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-sm border text-[8px] font-bold ${
                      tr
                        ? "border-blue-300 bg-blue-600 text-white"
                        : "border-zinc-600 bg-zinc-800 text-zinc-500 hover:border-blue-400 hover:text-blue-300"
                    }`}
                    style={{ left: item.start * pxPerSec }}
                  >
                    {tr ? "T" : "+"}
                  </div>
                ))}
            </div>
          ))}
          {/* playhead */}
          <div
            ref={playheadRef}
            className="pointer-events-none absolute top-0 z-20 h-full w-0"
            style={{ transform: "translateX(0px)" }}
          >
            <div className="h-full w-[2px] bg-blue-500" />
            <div className="absolute top-0 -left-[6px] h-[14px] w-[14px] rotate-45 bg-blue-500" />
          </div>
        </div>
      </div>
      {menu &&
        (() => {
          const mc = clips.find((c) => c.id === menu.clipId);
          return mc ? (
            <ClipContextMenu
              x={menu.x}
              y={menu.y}
              clip={mc}
              canPaste={canPaste}
              onClose={() => setMenu(null)}
              onCut={onCut}
              onCopy={onCopy}
              onPaste={onPaste}
              onDeleteClip={onDeleteClip}
              onRippleDelete={onRippleDelete}
              onNest={onNest}
              onSetSpeed={onSetSpeed}
              onAutoReframe={onAutoReframe}
              onStabilize={onStabilize}
              onApplyEffect={onApplyEffect}
            />
          ) : null;
        })()}
    </div>
  );
}

export type { Asset };
