"use client";

import type {
  Clip,
  ClipMask,
  ClipTransition,
  EffectType,
  Keyframe,
  MotionKfs,
  TextData,
  TransitionType,
} from "./types";
import {
  EFFECT_DEFS,
  TEXT_ANIMS,
  TEXT_FONTS,
  TRANSITION_DEFS,
  clipDuration,
  evalKfs,
  evalMask,
  makeEffect,
  makeMask,
} from "./types";
import type { WheelsParams } from "./color";
import CurveEditor from "./CurveEditor";
import ColorWheels from "./ColorWheels";
import RgbCurves from "./RgbCurves";
import { ClipAudioFx } from "./AudioFx";
import { useState } from "react";

interface EffectControlsProps {
  clip: Clip | null;
  playhead: number;
  onSeek: (t: number) => void;
  /** Update without pushing history (continuous gestures). */
  onUpdateClip: (id: string, fn: (c: Clip) => Clip) => void;
  /** Push history, then update (discrete actions). */
  onEditClip: (id: string, fn: (c: Clip) => Clip) => void;
  onBeginEdit: () => void;
  onDeleteClip: () => void;
  transition: ClipTransition | undefined;
  onPatchTransition: (patch: Partial<ClipTransition>) => void;
  onRemoveTransition: () => void;
}

const EPS = 1 / 30;
const labelClass = "text-[11px] font-semibold uppercase tracking-wide text-zinc-400";
const sliderClass = "w-full accent-blue-600";
const numClass =
  "w-20 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-none focus:border-blue-500";

function kfAt(kfs: Keyframe[] | undefined, t: number): Keyframe | undefined {
  return kfs?.find((k) => Math.abs(k.t - t) < EPS);
}
function setKf(kfs: Keyframe[] | undefined, t: number, v: number): Keyframe[] {
  const arr = [...(kfs ?? [])];
  const i = arr.findIndex((k) => Math.abs(k.t - t) < EPS);
  if (i >= 0) arr[i] = { ...arr[i], v };
  else arr.push({ t, v });
  return arr.sort((a, b) => a.t - b.t);
}
function delKf(kfs: Keyframe[] | undefined, t: number): Keyframe[] {
  return (kfs ?? []).filter((k) => Math.abs(k.t - t) >= EPS);
}
function navKf(kfs: Keyframe[] | undefined, t: number, dir: -1 | 1): number | null {
  const arr = [...(kfs ?? [])].sort((a, b) => a.t - b.t);
  if (dir < 0) {
    const prev = arr.filter((k) => k.t < t - EPS);
    return prev.length > 0 ? prev[prev.length - 1].t : null;
  }
  const next = arr.filter((k) => k.t > t + EPS);
  return next.length > 0 ? next[0].t : null;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-zinc-800 py-2.5">
      <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-300">{title}</h4>
      {children}
    </div>
  );
}

/** A numeric property row with keyframe diamond controls. */
function KfRow({
  label,
  value,
  display,
  min,
  max,
  step = 1,
  kfs,
  hasKf,
  onInput,
  onToggle,
  onDiamond,
  onNav,
  onBeginEdit,
}: {
  label: string;
  value: number;
  display?: string;
  min: number;
  max: number;
  step?: number;
  kfs: Keyframe[] | undefined;
  hasKf: boolean;
  onInput: (v: number) => void;
  onToggle: () => void;
  onDiamond: () => void;
  onNav: (dir: -1 | 1) => void;
  onBeginEdit: () => void;
}) {
  const enabled = kfs !== undefined;
  return (
    <div className="py-1">
      <div className="mb-0.5 flex items-center gap-1">
        <span className="flex-1 text-xs text-zinc-300">
          {label} <span className="tabular-nums text-zinc-500">{display ?? value.toFixed(step < 1 ? 1 : 0)}</span>
        </span>
        {enabled && (
          <>
            <button type="button" onClick={() => onNav(-1)} title="Previous keyframe" className="rounded px-1 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200">◀</button>
            <button type="button" onClick={() => onNav(1)} title="Next keyframe" className="rounded px-1 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200">▶</button>
            <button type="button" onClick={onDiamond} title="Add / remove keyframe at playhead" className="rounded px-1 text-xs text-blue-400 hover:bg-zinc-800">
              <span aria-hidden>{hasKf ? "◆" : "◇"}</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onToggle}
          title={enabled ? "Disable keyframes" : "Enable keyframes"}
          aria-pressed={enabled}
          className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${enabled ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-500 hover:text-zinc-300"}`}
        >
          KEY
        </button>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, value))}
        onPointerDown={onBeginEdit}
        onChange={(e) => onInput(parseFloat(e.target.value))}
        className={sliderClass}
        aria-label={label}
      />
    </div>
  );
}

function MotionSection({
  clip,
  localT,
  playhead,
  onSeek,
  onUpdateClip,
  onEditClip,
  onBeginEdit,
}: {
  clip: Clip;
  localT: number;
  playhead: number;
  onSeek: (t: number) => void;
  onUpdateClip: EffectControlsProps["onUpdateClip"];
  onEditClip: EffectControlsProps["onEditClip"];
  onBeginEdit: () => void;
}) {
  const id = clip.id;
  const goNav = (kfs: Keyframe[] | undefined, dir: -1 | 1) => {
    const nt = navKf(kfs, localT, dir);
    if (nt !== null) onSeek(clip.start + nt);
  };

  const row = (
    key: keyof MotionKfs & ("x" | "y" | "scale" | "rotation" | "opacity"),
    label: string,
    base: number,
    min: number,
    max: number,
    step = 1,
  ) => {
    const kfs = clip.kfs[key];
    const val = evalKfs(kfs, base, localT);
    return (
      <KfRow
        key={key}
        label={label}
        value={val}
        min={min}
        max={max}
        step={step}
        kfs={kfs}
        hasKf={!!kfAt(kfs, localT)}
        onBeginEdit={onBeginEdit}
        onInput={(v) => {
          if (kfs !== undefined) {
            onUpdateClip(id, (c) => ({
              ...c,
              [key === "x" ? "posX" : key === "y" ? "posY" : key]: v,
              kfs: { ...c.kfs, [key]: setKf(c.kfs[key], localT, v) },
            }));
          } else {
            onUpdateClip(id, (c) => ({
              ...c,
              [key === "x" ? "posX" : key === "y" ? "posY" : key]: v,
            }));
          }
        }}
        onToggle={() =>
          onEditClip(id, (c) =>
            c.kfs[key] !== undefined
              ? { ...c, kfs: { ...c.kfs, [key]: undefined } }
              : { ...c, kfs: { ...c.kfs, [key]: [{ t: localT, v: base }] } },
          )
        }
        onDiamond={() =>
          onEditClip(id, (c) => {
            const cur = c.kfs[key] ?? [];
            return kfAt(cur, localT)
              ? { ...c, kfs: { ...c.kfs, [key]: delKf(cur, localT) } }
              : { ...c, kfs: { ...c.kfs, [key]: setKf(cur, localT, evalKfs(cur, base, localT)) } };
          })
        }
        onNav={(dir) => goNav(kfs, dir)}
      />
    );
  };

  return (
    <Section title="Motion">
      <div className="mb-1 flex items-center gap-2">
        <span className="flex-1 text-xs text-zinc-300">Position</span>
        {(["x", "y"] as const).map((ax) => (
          <label key={ax} className="flex items-center gap-1 text-[11px] text-zinc-500">
            {ax.toUpperCase()}
            <input
              type="number"
              step="1"
              value={Number((ax === "x" ? clip.posX : clip.posY).toFixed(1))}
              onFocus={onBeginEdit}
              onChange={(e) => {
                const v = Math.max(-100, Math.min(200, parseFloat(e.target.value) || 0));
                const kfKey = ax;
                if (clip.kfs[kfKey] !== undefined) {
                  onUpdateClip(id, (c) => ({
                    ...c,
                    [ax === "x" ? "posX" : "posY"]: v,
                    kfs: { ...c.kfs, [kfKey]: setKf(c.kfs[kfKey], localT, v) },
                  }));
                } else {
                  onUpdateClip(id, (c) => ({ ...c, [ax === "x" ? "posX" : "posY"]: v }));
                }
              }}
              className={numClass}
              aria-label={`Position ${ax}`}
            />
          </label>
        ))}
        <button
          type="button"
          onClick={() =>
            onEditClip(id, (c) =>
              c.kfs.x !== undefined || c.kfs.y !== undefined
                ? { ...c, kfs: { ...c.kfs, x: undefined, y: undefined } }
                : {
                    ...c,
                    kfs: {
                      ...c.kfs,
                      x: [{ t: localT, v: c.posX }],
                      y: [{ t: localT, v: c.posY }],
                    },
                  },
            )
          }
          title="Toggle position keyframes"
          aria-pressed={clip.kfs.x !== undefined}
          className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${clip.kfs.x !== undefined ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-500 hover:text-zinc-300"}`}
        >
          KEY
        </button>
      </div>
      {row("scale", "Scale %", clip.scale, 1, 400)}
      {row("rotation", "Rotation °", clip.rotation, -180, 180)}
      {row("opacity", "Opacity %", clip.opacity, 0, 100)}
      <p className="mt-1 text-[10px] leading-relaxed text-zinc-600">
        KEY enables keyframes. Move the playhead, press ◆ to set a keyframe, and
        values blend between diamonds.
      </p>
    </Section>
  );
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.split("").map((x) => x + x).join("") : h;
  return [
    parseInt(v.slice(0, 2), 16) || 0,
    parseInt(v.slice(2, 4), 16) || 0,
    parseInt(v.slice(4, 6), 16) || 0,
  ];
}

type GraphPropId = "x" | "y" | "scale" | "rotation" | "opacity" | "volume" | "speed";
const GRAPH_PROPS: { id: GraphPropId; label: string; min: number; max: number }[] = [
  { id: "x", label: "Position X %", min: -100, max: 200 },
  { id: "y", label: "Position Y %", min: -100, max: 200 },
  { id: "scale", label: "Scale %", min: 1, max: 400 },
  { id: "rotation", label: "Rotation °", min: -180, max: 180 },
  { id: "opacity", label: "Opacity %", min: 0, max: 100 },
  { id: "volume", label: "Volume %", min: 0, max: 150 },
  { id: "speed", label: "Speed ×", min: 0.1, max: 4 },
];

/** Curve/graph editor for one keyframable property, with easing + bezier handles. */
function GraphSection({
  clip,
  onUpdateClip,
  onEditClip,
  onBeginEdit,
}: {
  clip: Clip;
  onUpdateClip: EffectControlsProps["onUpdateClip"];
  onEditClip: EffectControlsProps["onEditClip"];
  onBeginEdit: () => void;
}) {
  const [propId, setPropId] = useState<GraphPropId>("scale");
  const id = clip.id;
  const dur = clipDuration(clip);
  const def = GRAPH_PROPS.find((p) => p.id === propId)!;

  const getKfs = (): Keyframe[] | undefined => {
    if (propId === "volume") return clip.volKfs.length > 0 ? clip.volKfs : undefined;
    if (propId === "speed") return clip.speedKfs.length > 0 ? clip.speedKfs : undefined;
    return clip.kfs[propId as keyof MotionKfs];
  };
  const base =
    propId === "volume"
      ? clip.volume
      : propId === "speed"
        ? 1
        : propId === "x"
          ? clip.posX
          : propId === "y"
            ? clip.posY
            : clip[propId as "scale" | "rotation" | "opacity"];
  const apply = (kfs: Keyframe[], live: boolean) => {
    const fn = (c: Clip): Clip => {
      if (propId === "volume") return { ...c, volKfs: kfs };
      if (propId === "speed") return { ...c, speedKfs: kfs };
      return { ...c, kfs: { ...c.kfs, [propId]: kfs } };
    };
    if (live) onUpdateClip(id, fn);
    else onEditClip(id, fn);
  };
  const enable = () => {
    const t = 0;
    if (propId === "volume")
      onEditClip(id, (c) => ({ ...c, volKfs: [{ t, v: c.volume }] }));
    else if (propId === "speed")
      onEditClip(id, (c) => ({
        ...c,
        speedKfs: [
          { t, v: 1 },
          { t: Math.max(0.2, dur - 0.01), v: 1 },
        ],
      }));
    else
      onEditClip(id, (c) => ({
        ...c,
        kfs: { ...c.kfs, [propId]: [{ t, v: base }] },
      }));
  };

  const kfs = getKfs();
  return (
    <Section title="Graph">
      <div className="mb-2 flex gap-1.5">
        <select
          value={propId}
          onChange={(e) => setPropId(e.target.value as GraphPropId)}
          className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500"
          aria-label="Graph property"
        >
          {GRAPH_PROPS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        {!kfs && (
          <button
            type="button"
            onClick={enable}
            className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
          >
            Enable keys
          </button>
        )}
      </div>
      {kfs ? (
        <CurveEditor
          label={def.label}
          kfs={kfs}
          base={base}
          min={def.min}
          max={def.max}
          duration={dur}
          onLive={(k) => apply(k, true)}
          onEdit={(k) => apply(k, false)}
          onBeginEdit={onBeginEdit}
        />
      ) : (
        <p className="text-[11px] leading-relaxed text-zinc-500">
          Keyframes are off for {def.label}. Enable them to draw the curve.
        </p>
      )}
    </Section>
  );
}

const IDENTITY_PTS: [number, number][] = [
  [0, 0],
  [1, 1],
];
const identityCurves = (): Record<"master" | "r" | "g" | "b", [number, number][]> => ({
  master: IDENTITY_PTS.map((p) => [...p] as [number, number]),
  r: IDENTITY_PTS.map((p) => [...p] as [number, number]),
  g: IDENTITY_PTS.map((p) => [...p] as [number, number]),
  b: IDENTITY_PTS.map((p) => [...p] as [number, number]),
});

const MASK_KF_ROWS = [
  { key: "x", prop: "posX", label: "Position X %", min: -50, max: 150, step: 0.5 },
  { key: "y", prop: "posY", label: "Position Y %", min: -50, max: 150, step: 0.5 },
  { key: "size", prop: "size", label: "Size %", min: 1, max: 150, step: 0.5 },
  { key: "rotation", prop: "rotation", label: "Rotation \u00b0", min: -180, max: 180, step: 0.5 },
] as const;

/** Vector masks: per-clip rect/ellipse masks with keyframable transform. */
function MasksSection({
  clip,
  localT,
  onSeek,
  onUpdateClip,
  onEditClip,
  onBeginEdit,
}: {
  clip: Clip;
  localT: number;
  onSeek: (t: number) => void;
  onUpdateClip: (id: string, fn: (c: Clip) => Clip) => void;
  onEditClip: (id: string, fn: (c: Clip) => Clip) => void;
  onBeginEdit: () => void;
}) {
  const id = clip.id;
  const masks = clip.masks;
  const [selMaskId, setSelMaskId] = useState<string | null>(null);
  const sel = masks.find((m) => m.id === selMaskId) ?? masks[0] ?? null;

  const patchMask = (maskId: string, fn: (m: ClipMask) => ClipMask) =>
    onUpdateClip(id, (c) => ({ ...c, masks: c.masks.map((m) => (m.id === maskId ? fn(m) : m)) }));
  const editMask = (maskId: string, fn: (m: ClipMask) => ClipMask) =>
    onEditClip(id, (c) => ({ ...c, masks: c.masks.map((m) => (m.id === maskId ? fn(m) : m)) }));

  const addMask = (shape: "rect" | "ellipse") => {
    onBeginEdit();
    const m = makeMask(shape);
    m.name = `${shape === "rect" ? "Rectangle" : "Ellipse"} ${masks.length + 1}`;
    onUpdateClip(id, (c) => ({ ...c, masks: [...c.masks, m] }));
    setSelMaskId(m.id);
  };

  const addPreset = (kind: "face" | "spot") => {
    onBeginEdit();
    const m = makeMask("ellipse");
    m.name = kind === "face" ? "Face" : "Spotlight";
    m.feather = kind === "face" ? 25 : 40;
    if (kind === "spot") m.size = 45;
    const fx = kind === "face" ? makeEffect("blur") : makeEffect("brightness-contrast");
    if (kind === "face") {
      fx.params.radius = 14;
    } else {
      fx.params.brightness = -70;
      fx.params.contrast = -10;
    }
    fx.mask = { maskId: m.id, mode: kind === "face" ? "inside" : "outside" };
    onUpdateClip(id, (c) => ({ ...c, masks: [...c.masks, m], effects: [...c.effects, fx] }));
    setSelMaskId(m.id);
  };

  const setFxMask = (fxId: string, maskId: string) =>
    onEditClip(id, (c) => ({
      ...c,
      effects: c.effects.map((fx) =>
        fx.id === fxId
          ? { ...fx, mask: maskId ? { maskId, mode: fx.mask?.mode ?? "inside" } : null }
          : fx,
      ),
    }));
  const toggleFxMaskMode = (fxId: string) =>
    onEditClip(id, (c) => ({
      ...c,
      effects: c.effects.map((fx) =>
        fx.id === fxId && fx.mask
          ? { ...fx, mask: { ...fx.mask, mode: fx.mask.mode === "inside" ? "outside" : "inside" } }
          : fx,
      ),
    }));

  return (
    <Section title={`Masks (${masks.length})`}>
      <div className="mb-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => addMask("rect")} className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700">
          + Rectangle
        </button>
        <button type="button" onClick={() => addMask("ellipse")} className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700">
          + Ellipse
        </button>
        <button type="button" onClick={() => addPreset("face")} title="Ellipse mask + blur inside the mask" className="rounded-lg bg-purple-900/60 px-2.5 py-1.5 text-xs font-semibold text-purple-200 hover:bg-purple-900">
          Blur Face
        </button>
        <button type="button" onClick={() => addPreset("spot")} title="Ellipse mask + darken everything outside the mask" className="rounded-lg bg-purple-900/60 px-2.5 py-1.5 text-xs font-semibold text-purple-200 hover:bg-purple-900">
          Spotlight
        </button>
      </div>
      {masks.length === 0 && (
        <p className="text-[11px] text-zinc-500">
          Masks let effects target part of the frame. Add one, position it, then
          assign it to an effect below.
        </p>
      )}
      {masks.length > 0 && (
        <div className="mb-1 flex flex-wrap gap-1">
          {masks.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelMaskId(m.id)}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                sel?.id === m.id ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              }`}
            >
              {m.shape === "rect" ? "\u25a0" : "\u25cf"} {m.name}
            </button>
          ))}
        </div>
      )}
      {sel && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2">
          <div className="mb-1 flex items-center gap-1.5">
            <input
              value={sel.name}
              onFocus={onBeginEdit}
              onChange={(e) => patchMask(sel.id, (m) => ({ ...m, name: e.target.value }))}
              className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-none focus:border-blue-500"
              aria-label="Mask name"
            />
            <button
              type="button"
              onClick={() => {
                onBeginEdit();
                onUpdateClip(id, (c) => ({
                  ...c,
                  masks: c.masks.filter((m) => m.id !== sel.id),
                  effects: c.effects.map((fx) =>
                    fx.mask?.maskId === sel.id ? { ...fx, mask: null } : fx,
                  ),
                }));
                setSelMaskId(null);
              }}
              className="rounded px-1.5 py-0.5 text-xs text-zinc-500 hover:bg-red-950 hover:text-red-300"
              title="Delete mask"
            >
              ×
            </button>
          </div>
          {MASK_KF_ROWS.map((row) => {
            const sm = sel;
            if (!sm) return null;
            const kfs = sm.kfs[row.key] ?? [];
            const base = sm[row.prop];
            const val = evalKfs(kfs, base, localT);
            const kfsOn = kfs.length > 0 ? kfs : undefined;
            return (
              <KfRow
                key={row.key}
                label={row.label}
                value={val}
                min={row.min}
                max={row.max}
                step={row.step}
                kfs={kfsOn}
                hasKf={!!kfAt(kfs, localT)}
                onBeginEdit={onBeginEdit}
                onInput={(v) => {
                  if (kfs.length > 0) {
                    patchMask(sm.id, (m) => ({
                      ...m,
                      [row.prop]: v,
                      kfs: { ...m.kfs, [row.key]: setKf(m.kfs[row.key], localT, v) },
                    }));
                  } else patchMask(sm.id, (m) => ({ ...m, [row.prop]: v }));
                }}
                onToggle={() =>
                  editMask(sm.id, (m) =>
                    (m.kfs[row.key] ?? []).length > 0
                      ? { ...m, kfs: { ...m.kfs, [row.key]: [] } }
                      : { ...m, kfs: { ...m.kfs, [row.key]: [{ t: localT, v: base }] } },
                  )
                }
                onDiamond={() =>
                  editMask(sm.id, (m) =>
                    kfAt(m.kfs[row.key], localT)
                      ? { ...m, kfs: { ...m.kfs, [row.key]: delKf(m.kfs[row.key], localT) } }
                      : {
                          ...m,
                          kfs: {
                            ...m.kfs,
                            [row.key]: setKf(m.kfs[row.key], localT, evalKfs(m.kfs[row.key], base, localT)),
                          },
                        },
                  )
                }
                onNav={(dir) => {
                  const nt = navKf(kfs, localT, dir);
                  if (nt !== null) onSeek(clip.start + nt);
                }}
              />
            );
          })}
          <label className="block py-0.5">
            <span className="flex justify-between text-[11px] text-zinc-400">
              <span>Feather</span>
              <span className="tabular-nums">{sel.feather.toFixed(0)}</span>
            </span>
            <input
              type="range" min="0" max="100" step="1" value={sel.feather}
              onPointerDown={onBeginEdit}
              onChange={(e) => patchMask(sel.id, (m) => ({ ...m, feather: parseFloat(e.target.value) }))}
              className={sliderClass} aria-label="Mask feather"
            />
          </label>
          <label className="block py-0.5">
            <span className="flex justify-between text-[11px] text-zinc-400">
              <span>Opacity</span>
              <span className="tabular-nums">{sel.opacity.toFixed(0)}%</span>
            </span>
            <input
              type="range" min="0" max="100" step="1" value={sel.opacity}
              onPointerDown={onBeginEdit}
              onChange={(e) => patchMask(sel.id, (m) => ({ ...m, opacity: parseFloat(e.target.value) }))}
              className={sliderClass} aria-label="Mask opacity"
            />
          </label>
          <label className="flex items-center gap-2 py-1">
            <input
              type="checkbox" checked={sel.invert}
              onChange={(e) => { onBeginEdit(); patchMask(sel.id, (m) => ({ ...m, invert: e.target.checked })); }}
              className="accent-blue-600"
            />
            <span className="text-xs text-zinc-300">Invert mask</span>
          </label>
        </div>
      )}
      {clip.effects.length > 0 && (
        <div className="mt-2">
          <p className={labelClass}>Effect targeting</p>
          {clip.effects.map((fx) => {
            const def = EFFECT_DEFS.find((d) => d.type === fx.type)!;
            return (
              <div key={fx.id} className="flex items-center gap-1.5 py-0.5">
                <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-400">{def.label}</span>
                <select
                  value={fx.mask?.maskId ?? ""}
                  onChange={(e) => setFxMask(fx.id, e.target.value)}
                  className="max-w-28 rounded-md border border-zinc-700 bg-zinc-900 px-1 py-1 text-[11px] text-zinc-200 outline-none focus:border-blue-500"
                  aria-label={`${def.label} mask`}
                >
                  <option value="">Full frame</option>
                  {masks.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
                {fx.mask && (
                  <button
                    type="button"
                    onClick={() => toggleFxMaskMode(fx.id)}
                    title="Toggle inside / outside"
                    className="rounded-md bg-zinc-800 px-2 py-1 text-[11px] font-bold text-zinc-200 hover:bg-zinc-700"
                  >
                    {fx.mask.mode === "inside" ? "Inside" : "Outside"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

export default function EffectControls(props: EffectControlsProps) {
  const { clip, playhead, onSeek, onUpdateClip, onEditClip, onBeginEdit, onDeleteClip } = props;
  if (!clip) {
    return (
      <p className="py-10 text-center text-xs leading-relaxed text-zinc-500">
        Select a clip on the timeline
        <br />
        to edit its motion, effects and keyframes.
      </p>
    );
  }
  const id = clip.id;
  const dur = clipDuration(clip);
  const localT = Math.max(0, Math.min(dur, playhead - clip.start));
  const hasAudio = clip.kind === "video" || clip.kind === "audio";
  const hasPicture = clip.kind !== "audio";

  const volKfs = clip.volKfs.length > 0 ? clip.volKfs : undefined;
  const volVal = evalKfs(clip.volKfs, clip.volume, localT);

  const patchText = (patch: Partial<TextData>) =>
    onUpdateClip(id, (c) => ({ ...c, text: { ...c.text!, ...patch } }));

  return (
    <div className="scrollbar-thin -mr-1 max-h-full overflow-y-auto pr-1">
      <div className="mb-1 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-zinc-100" title={clip.name}>{clip.name}</p>
          <p className="text-[10px] uppercase tracking-wide text-zinc-500">
            {clip.kind} · {clip.track} · {dur.toFixed(2)}s
          </p>
        </div>
        <button
          type="button"
          onClick={onDeleteClip}
          title="Remove clip from timeline (Del)"
          className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-red-400 transition hover:bg-red-950"
        >
          Delete
        </button>
      </div>

      {hasPicture && (
        <MotionSection
          clip={clip}
          localT={localT}
          playhead={playhead}
          onSeek={onSeek}
          onUpdateClip={onUpdateClip}
          onEditClip={onEditClip}
          onBeginEdit={onBeginEdit}
        />
      )}

      {hasAudio && (
        <Section title="Volume">
          <KfRow
            label="Level %"
            value={volVal}
            min={0}
            max={150}
            kfs={volKfs}
            hasKf={!!kfAt(clip.volKfs, localT)}
            onBeginEdit={onBeginEdit}
            onInput={(v) => {
              if (clip.volKfs.length > 0) {
                onUpdateClip(id, (c) => ({
                  ...c,
                  volume: Math.min(150, v),
                  volKfs: setKf(c.volKfs, localT, Math.min(150, v)),
                }));
              } else onUpdateClip(id, (c) => ({ ...c, volume: Math.min(150, v) }));
            }}
            onToggle={() =>
              onEditClip(id, (c) =>
                c.volKfs.length > 0 ? { ...c, volKfs: [] } : { ...c, volKfs: [{ t: localT, v: c.volume }] },
              )
            }
            onDiamond={() =>
              onEditClip(id, (c) =>
                kfAt(c.volKfs, localT)
                  ? { ...c, volKfs: delKf(c.volKfs, localT) }
                  : { ...c, volKfs: setKf(c.volKfs, localT, evalKfs(c.volKfs, c.volume, localT)) },
              )
            }
            onNav={(dir) => {
              const nt = navKf(clip.volKfs, localT, dir);
              if (nt !== null) onSeek(clip.start + nt);
            }}
          />
          <div className="flex gap-2">
            {(["fadeIn", "fadeOut"] as const).map((k) => (
              <label key={k} className="flex-1">
                <span className={labelClass}>{k === "fadeIn" ? "Fade in (s)" : "Fade out (s)"}</span>
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.1"
                  value={clip[k]}
                  onFocus={onBeginEdit}
                  onChange={(e) =>
                    onUpdateClip(id, (c) => ({ ...c, [k]: Math.max(0, Math.min(10, parseFloat(e.target.value) || 0)) }))
                  }
                  className={numClass}
                />
              </label>
            ))}
          </div>
        </Section>
      )}

      {hasAudio && (
        <Section title="Audio FX">
          <ClipAudioFx
            fx={clip.audioFx}
            duckRole={clip.duckRole}
            onBeginEdit={onBeginEdit}
            onFx={(next) => onUpdateClip(id, (c) => ({ ...c, audioFx: next }))}
            onRole={(r) => onEditClip(id, (c) => ({ ...c, duckRole: r }))}
          />
        </Section>
      )}

      {(clip.kind === "video" || clip.kind === "audio") && (
        <Section title="Speed">
          <div className="flex gap-1.5">
            {[0.5, 1, 1.5, 2].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onEditClip(id, (c) => ({ ...c, speed: s, speedKfs: [] }))}
                className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                  clip.speed === s && clip.speedKfs.length === 0 ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                }`}
              >
                {s}×
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              onEditClip(id, (c) =>
                c.speedKfs.length > 0
                  ? { ...c, speedKfs: [] }
                  : {
                      ...c,
                      speedKfs: [
                        { t: 0, v: 1 },
                        { t: Math.max(0.2, dur - 0.01), v: 1 },
                      ],
                    },
              )
            }
            aria-pressed={clip.speedKfs.length > 0}
            className={`mt-2 w-full rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
              clip.speedKfs.length > 0 ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
          >
            {clip.speedKfs.length > 0 ? "Speed ramping: ON" : "Enable speed ramping"}
          </button>
          {clip.speedKfs.length > 0 && (
            <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-500">
              Time remap is on — draw the speed curve in the Graph section below
              (e.g. dip to 0.25× for slow-mo). Video resamples frame-accurately;
              audio pitch-shifts with speed.
            </p>
          )}
        </Section>
      )}

      {clip.kind !== "adjustment" && (
        <GraphSection
          clip={clip}
          onUpdateClip={onUpdateClip}
          onEditClip={onEditClip}
          onBeginEdit={onBeginEdit}
        />
      )}

      {(clip.kind === "video" || clip.kind === "image") && (
        <Section title="Crop %">
          <div className="grid grid-cols-2 gap-x-3">
            {(["cropL", "cropR", "cropT", "cropB"] as const).map((k) => (
              <label key={k} className="block py-0.5">
                <span className="flex justify-between text-[11px] text-zinc-400">
                  <span>{k === "cropL" ? "Left" : k === "cropR" ? "Right" : k === "cropT" ? "Top" : "Bottom"}</span>
                  <span className="tabular-nums">{clip[k]}%</span>
                </span>
                <input
                  type="range"
                  min="0"
                  max="40"
                  value={clip[k]}
                  onPointerDown={onBeginEdit}
                  onChange={(e) => onUpdateClip(id, (c) => ({ ...c, [k]: parseInt(e.target.value, 10) }))}
                  className={sliderClass}
                  aria-label={`Crop ${k}`}
                />
              </label>
            ))}
          </div>
        </Section>
      )}

      {hasPicture && (
        <Section title={`Effects (${clip.effects.length})`}>
          {clip.effects.length === 0 && (
            <p className="text-[11px] text-zinc-500">
              No effects. Add some from the Effects tab — or drag one onto the clip.
            </p>
          )}
          {clip.effects.map((fx, idx) => {
            const def = EFFECT_DEFS.find((d) => d.type === fx.type)!;
            return (
              <div key={fx.id} className="mb-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2">
                <div className="mb-1 flex items-center gap-1">
                  <span className="flex-1 text-xs font-semibold text-zinc-200">{def.label}</span>
                  <button type="button" disabled={idx === 0} onClick={() => onEditClip(id, (c) => {
                    const fx2 = [...c.effects]; [fx2[idx - 1], fx2[idx]] = [fx2[idx], fx2[idx - 1]];
                    return { ...c, effects: fx2 };
                  })} className="rounded px-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-20" title="Move up">↑</button>
                  <button type="button" disabled={idx === clip.effects.length - 1} onClick={() => onEditClip(id, (c) => {
                    const fx2 = [...c.effects]; [fx2[idx + 1], fx2[idx]] = [fx2[idx], fx2[idx + 1]];
                    return { ...c, effects: fx2 };
                  })} className="rounded px-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-20" title="Move down">↓</button>
                  <button type="button" onClick={() => onEditClip(id, (c) => ({ ...c, effects: c.effects.filter((e) => e.id !== fx.id) }))} className="rounded px-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-red-400" title="Remove effect">×</button>
                </div>
                {fx.type === "chroma" && (
                  <div className="mb-1 flex items-center gap-2">
                    <span className="text-[11px] text-zinc-400">Key color</span>
                    <input
                      type="color"
                      value={rgbToHex(fx.params.keyR ?? 0, fx.params.keyG ?? 177, fx.params.keyB ?? 64)}
                      onChange={(e) => {
                        const [r, g, b] = hexToRgb(e.target.value);
                        onBeginEdit();
                        onUpdateClip(id, (c) => ({
                          ...c,
                          effects: c.effects.map((fx2) =>
                            fx2.id === fx.id
                              ? { ...fx2, params: { ...fx2.params, keyR: r, keyG: g, keyB: b } }
                              : fx2,
                          ),
                        }));
                      }}
                      className="h-7 w-12 cursor-pointer rounded-md border border-zinc-700 bg-zinc-900"
                      aria-label="Chroma key color"
                    />
                    <span className="text-[10px] text-zinc-600">pick the screen color</span>
                  </div>
                )}
                {fx.type === "color-wheels" && (
                  <ColorWheels
                    value={fx.params as unknown as WheelsParams}
                    onBeginEdit={onBeginEdit}
                    onChange={(patch) =>
                      onUpdateClip(id, (c) => ({
                        ...c,
                        effects: c.effects.map((fx2) =>
                          fx2.id === fx.id ? { ...fx2, params: { ...fx2.params, ...patch } } : fx2,
                        ),
                      }))
                    }
                  />
                )}
                {fx.type === "rgb-curves" && (
                  <RgbCurves
                    value={fx.curves ?? identityCurves()}
                    onBeginEdit={onBeginEdit}
                    onChange={(channel, pts) =>
                      onUpdateClip(id, (c) => ({
                        ...c,
                        effects: c.effects.map((fx2) =>
                          fx2.id === fx.id
                            ? { ...fx2, curves: { ...(fx2.curves ?? identityCurves()), [channel]: pts } }
                            : fx2,
                        ),
                      }))
                    }
                  />
                )}
                {def.params.filter((p) => !p.hidden).map((p) => (
                  <label key={p.key} className="block py-0.5">
                    <span className="flex justify-between text-[11px] text-zinc-400">
                      <span>{p.label}</span>
                      <span className="tabular-nums">{(fx.params[p.key] ?? p.def).toFixed(p.step < 1 ? 1 : 0)}</span>
                    </span>
                    <input
                      type="range"
                      min={p.min}
                      max={p.max}
                      step={p.step}
                      value={fx.params[p.key] ?? p.def}
                      onPointerDown={onBeginEdit}
                      onChange={(e) =>
                        onUpdateClip(id, (c) => ({
                          ...c,
                          effects: c.effects.map((fx2) =>
                            fx2.id === fx.id ? { ...fx2, params: { ...fx2.params, [p.key]: parseFloat(e.currentTarget.value) } } : fx2,
                          ),
                        }))
                      }
                      className={sliderClass}
                      aria-label={p.label}
                    />
                  </label>
                ))}
              </div>
            );
          })}
        </Section>
      )}

      {hasPicture && (
        <MasksSection
          clip={clip}
          localT={localT}
          onSeek={onSeek}
          onUpdateClip={onUpdateClip}
          onEditClip={onEditClip}
          onBeginEdit={onBeginEdit}
        />
      )}

      {hasPicture && props.transition && (
        <Section title="Transition (in-point)">
          <div className="flex items-center gap-2">
            <select
              value={props.transition.type}
              onChange={(e) => props.onPatchTransition({ type: e.target.value as TransitionType })}
              className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500"
              aria-label="Transition type"
            >
              {TRANSITION_DEFS.map((d) => (
                <option key={d.type} value={d.type}>{d.label}</option>
              ))}
            </select>
            <button type="button" onClick={props.onRemoveTransition} className="rounded-md bg-zinc-800 px-2 py-1.5 text-xs text-red-400 hover:bg-red-950" title="Remove transition">×</button>
          </div>
          <label className="mt-1 block">
            <span className="flex justify-between text-[11px] text-zinc-400">
              <span>Duration</span>
              <span className="tabular-nums">{props.transition.duration.toFixed(1)}s</span>
            </span>
            <input
              type="range"
              min="0.1"
              max="2"
              step="0.1"
              value={props.transition.duration}
              onPointerDown={onBeginEdit}
              onChange={(e) => props.onPatchTransition({ duration: parseFloat(e.target.value) })}
              className={sliderClass}
              aria-label="Transition duration"
            />
          </label>
        </Section>
      )}

      {clip.kind === "text" && clip.text && (
        <Section title="Text">
          <textarea
            value={clip.text.text}
            rows={2}
            onFocus={onBeginEdit}
            onChange={(e) => patchText({ text: e.target.value })}
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-blue-500"
            aria-label="Text content"
          />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label>
              <span className={labelClass}>Font</span>
              <select value={clip.text.font} onChange={(e) => { onBeginEdit(); patchText({ font: e.target.value }); }} className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500">
                {TEXT_FONTS.map((f) => (
                  <option key={f} value={f}>{f.split(",")[0]}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={labelClass}>Animation</span>
              <select value={clip.text.anim} onChange={(e) => { onBeginEdit(); patchText({ anim: e.target.value as TextData["anim"] }); }} className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500">
                {TEXT_ANIMS.map((a) => (
                  <option key={a.value} value={a.value}>{a.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={labelClass}>Size — {clip.text.size}</span>
              <input type="range" min="12" max="160" value={clip.text.size} onPointerDown={onBeginEdit} onChange={(e) => patchText({ size: parseInt(e.target.value, 10) })} className={sliderClass} aria-label="Font size" />
            </label>
            <div>
              <span className={labelClass}>Color</span>
              <div className="flex gap-1">
                <input type="color" value={clip.text.color} onChange={(e) => { onBeginEdit(); patchText({ color: e.target.value }); }} className="h-8 flex-1 cursor-pointer rounded-md border border-zinc-700 bg-zinc-900" aria-label="Text color" />
                {(["left", "center", "right"] as const).map((a) => (
                  <button key={a} type="button" onClick={() => { onBeginEdit(); patchText({ align: a }); }} title={`Align ${a}`} className={`rounded px-1.5 text-xs ${clip.text!.align === a ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400"}`}>{a[0].toUpperCase()}</button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={clip.text.bgEnabled} onChange={(e) => { onBeginEdit(); patchText({ bgEnabled: e.target.checked }); }} className="accent-blue-600" />
              <span className="text-xs text-zinc-300">Background box</span>
            </label>
            {clip.text.bgEnabled && (
              <label>
                <span className={labelClass}>Box color</span>
                <input type="color" value={clip.text.bg.startsWith("#") ? clip.text.bg : "#000000"} onChange={(e) => { onBeginEdit(); patchText({ bg: e.target.value }); }} className="h-8 w-full cursor-pointer rounded-md border border-zinc-700 bg-zinc-900" aria-label="Background color" />
              </label>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}

export type { EffectType };
