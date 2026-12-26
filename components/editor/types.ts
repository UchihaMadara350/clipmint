/** ClipMint NLE data model — multitrack Premiere-style timeline. */

import { easeProgress, type EaseMode } from "./anim";
export type { EaseMode };

export type TrackId = "V3" | "V2" | "V1" | "A1" | "A2";
export const VIDEO_TRACKS: TrackId[] = ["V3", "V2", "V1"];
export const AUDIO_TRACKS: TrackId[] = ["A1", "A2"];
/** Display order, top to bottom. */
export const TRACK_ORDER: TrackId[] = ["V3", "V2", "V1", "A1", "A2"];

export type BusId = "VA" | "A1" | "A2";
export const BUS_IDS: BusId[] = ["VA", "A1", "A2"];
export function busForTrack(t: TrackId): BusId {
  if (t === "A1") return "A1";
  if (t === "A2") return "A2";
  return "VA";
}
export function isVideoTrack(t: TrackId): boolean {
  return t === "V1" || t === "V2" || t === "V3";
}

/** A keyframe: t is seconds relative to the clip start. */
export interface Keyframe {
  t: number;
  v: number;
  /** Interpolation from this keyframe to the next. Default "linear". */
  ease?: EaseMode;
  /**
   * Bezier handle x-positions (0..1) within the segment, CSS cubic-bezier
   * style: control points at (c1, 0) and (c2, 1). Defaults 0.42 / 0.58.
   */
  c1?: number;
  c2?: number;
}

/** Interpolate keyframes at clip-local time t, honoring per-keyframe easing. Falls back to base. */
export function evalKfs(
  kfs: Keyframe[] | undefined,
  base: number,
  t: number,
): number {
  if (!kfs || kfs.length === 0) return base;
  const s = [...kfs].sort((a, b) => a.t - b.t);
  if (t <= s[0].t) return s[0].v;
  const last = s[s.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i];
    const b = s[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = Math.max(1e-6, b.t - a.t);
      const p = (t - a.t) / span;
      const e = easeProgress(a.ease ?? "linear", p, a.c1 ?? 0.42, a.c2 ?? 0.58);
      return a.v + (b.v - a.v) * e;
    }
  }
  return base;
}

export type EffectType =
  | "brightness-contrast"
  | "saturation"
  | "temperature"
  | "blur"
  | "vignette"
  | "grayscale"
  | "sepia"
  | "mirror"
  | "chroma"
  | "color-wheels"
  | "rgb-curves";

export interface EffectParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  /** Hidden params are edited via custom UI (e.g. the chroma color picker). */
  hidden?: boolean;
}

export interface EffectDef {
  type: EffectType;
  label: string;
  params: EffectParamDef[];
}

export const EFFECT_DEFS: EffectDef[] = [
  {
    type: "brightness-contrast",
    label: "Brightness & Contrast",
    params: [
      { key: "brightness", label: "Brightness", min: -100, max: 100, step: 1, def: 0 },
      { key: "contrast", label: "Contrast", min: -100, max: 100, step: 1, def: 0 },
    ],
  },
  {
    type: "saturation",
    label: "Saturation",
    params: [
      { key: "saturation", label: "Saturation", min: 0, max: 200, step: 1, def: 100 },
    ],
  },
  {
    type: "temperature",
    label: "Temperature & Tint",
    params: [
      { key: "temperature", label: "Temperature", min: -100, max: 100, step: 1, def: 0 },
      { key: "tint", label: "Tint", min: -100, max: 100, step: 1, def: 0 },
    ],
  },
  {
    type: "blur",
    label: "Gaussian Blur",
    params: [{ key: "radius", label: "Blurriness", min: 0, max: 25, step: 0.5, def: 5 }],
  },
  {
    type: "vignette",
    label: "Vignette",
    params: [{ key: "amount", label: "Amount", min: 0, max: 100, step: 1, def: 60 }],
  },
  {
    type: "grayscale",
    label: "Black & White",
    params: [{ key: "amount", label: "Amount", min: 0, max: 100, step: 1, def: 100 }],
  },
  {
    type: "sepia",
    label: "Sepia",
    params: [{ key: "amount", label: "Amount", min: 0, max: 100, step: 1, def: 80 }],
  },
  {
    type: "mirror",
    label: "Mirror",
    params: [
      { key: "horizontal", label: "Horizontal", min: 0, max: 1, step: 1, def: 1 },
      { key: "vertical", label: "Vertical", min: 0, max: 1, step: 1, def: 0 },
    ],
  },
  {
    type: "chroma",
    label: "Chroma Key",
    params: [
      { key: "keyR", label: "Key red", min: 0, max: 255, step: 1, def: 0, hidden: true },
      { key: "keyG", label: "Key green", min: 0, max: 255, step: 1, def: 177, hidden: true },
      { key: "keyB", label: "Key blue", min: 0, max: 255, step: 1, def: 64, hidden: true },
      { key: "tolerance", label: "Tolerance", min: 0, max: 100, step: 1, def: 28 },
      { key: "feather", label: "Edge feather", min: 0, max: 100, step: 1, def: 30 },
      { key: "spill", label: "Spill suppression", min: 0, max: 100, step: 1, def: 55 },
    ],
  },
  {
    type: "color-wheels",
    label: "Color Wheels (3-Way)",
    params: [
      { key: "shHue", label: "Shadow hue", min: 0, max: 360, step: 1, def: 200, hidden: true },
      { key: "shSat", label: "Shadow saturation", min: 0, max: 100, step: 1, def: 0, hidden: true },
      { key: "shLuma", label: "Shadow luma", min: -100, max: 100, step: 1, def: 0 },
      { key: "midHue", label: "Midtone hue", min: 0, max: 360, step: 1, def: 200, hidden: true },
      { key: "midSat", label: "Midtone saturation", min: 0, max: 100, step: 1, def: 0, hidden: true },
      { key: "midLuma", label: "Midtone luma", min: -100, max: 100, step: 1, def: 0 },
      { key: "hiHue", label: "Highlight hue", min: 0, max: 360, step: 1, def: 200, hidden: true },
      { key: "hiSat", label: "Highlight saturation", min: 0, max: 100, step: 1, def: 0, hidden: true },
      { key: "hiLuma", label: "Highlight luma", min: -100, max: 100, step: 1, def: 0 },
    ],
  },
  {
    type: "rgb-curves",
    label: "RGB Curves",
    params: [],
  },
];

export interface EffectInstance {
  id: string;
  type: EffectType;
  params: Record<string, number>;
  /**
   * Mask targeting. null = apply to the full frame. Otherwise the effect
   * applies only inside (or outside) the referenced clip mask.
   */
  mask: { maskId: string; mode: "inside" | "outside" } | null;
  /**
   * RGB Curves control points per channel, normalized 0..1.
   * Only used by the "rgb-curves" effect.
   */
  curves?: Record<"master" | "r" | "g" | "b", [number, number][]>;
}

export function makeEffect(type: EffectType): EffectInstance {
  const def = EFFECT_DEFS.find((d) => d.type === type)!;
  const params: Record<string, number> = {};
  for (const p of def.params) params[p.key] = p.def;
  const inst: EffectInstance = { id: uid("fx"), type, params, mask: null };
  if (type === "rgb-curves") {
    const diag: [number, number][] = [
      [0, 0],
      [1, 1],
    ];
    inst.curves = { master: [...diag], r: [...diag], g: [...diag], b: [...diag] };
  }
  return inst;
}

export type TransitionType =
  | "dissolve"
  | "dip-black"
  | "dip-white"
  | "wipe"
  | "slide"
  | "zoom"
  | "whip-pan"
  | "zoom-punch"
  | "blur-dissolve"
  | "flash"
  | "spin"
  | "glitch";

export const TRANSITION_DEFS: { type: TransitionType; label: string }[] = [
  { type: "dissolve", label: "Dissolve" },
  { type: "dip-black", label: "Dip to Black" },
  { type: "dip-white", label: "Dip to White" },
  { type: "wipe", label: "Wipe" },
  { type: "slide", label: "Slide" },
  { type: "zoom", label: "Zoom" },
  { type: "whip-pan", label: "Whip pan" },
  { type: "zoom-punch", label: "Zoom punch" },
  { type: "blur-dissolve", label: "Blur dissolve" },
  { type: "flash", label: "Flash" },
  { type: "spin", label: "Spin" },
  { type: "glitch", label: "Glitch" },
];

/**
 * Normalized 0..1 progress of a transition at timeline time t.
 * The transition occupies [bStart - duration, bStart) where bStart is the
 * B-side (incoming) clip's start. Pure: unit-tested in tests/editor6.ts.
 */
export function transitionProgress(t: number, bStart: number, duration: number): number {
  const d = Math.max(1e-6, duration);
  return Math.max(0, Math.min(1, (t - (bStart - duration)) / d));
}

/** Deterministic pseudo-random in [0,1) from an integer seed — no Math.random in render paths. */
export function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** A transition lives on the in-edge of the incoming (B-side) clip. */
export interface ClipTransition {
  id: string;
  clipId: string;
  type: TransitionType;
  /** seconds */
  duration: number;
}

export interface TextData {
  text: string;
  font: string;
  size: number;
  color: string;
  bgEnabled: boolean;
  bg: string;
  align: "left" | "center" | "right";
  fadeIn: number;
  fadeOut: number;
  anim:
    | "none"
    | "fade"
    | "slide-in"
    | "typewriter"
    | "fade-up"
    | "cinematic"
    | "pop";
}

/** Human labels for the text-clip animation picker (Effect Controls). */
export const TEXT_ANIMS: { value: TextData["anim"]; label: string }[] = [
  { value: "none", label: "None" },
  { value: "fade", label: "Fade" },
  { value: "slide-in", label: "Slide in" },
  { value: "typewriter", label: "Typewriter" },
  { value: "fade-up", label: "Fade up" },
  { value: "cinematic", label: "Cinematic drift" },
  { value: "pop", label: "Pop in" },
];

export type ClipKind = "video" | "audio" | "image" | "text" | "adjustment";

export interface MotionKfs {
  x?: Keyframe[];
  y?: Keyframe[];
  scale?: Keyframe[];
  rotation?: Keyframe[];
  opacity?: Keyframe[];
}

export interface Clip {
  id: string;
  kind: ClipKind;
  assetId: string | null;
  name: string;
  track: TrackId;
  /** Timeline start, seconds. */
  start: number;
  /** Source in-point, seconds. */
  in: number;
  /** Source out-point, seconds. */
  out: number;
  /** Base volume 0–100. */
  volume: number;
  /** Volume keyframes (clip-local seconds). */
  volKfs: Keyframe[];
  /** Audio fade in/out, seconds. */
  fadeIn: number;
  fadeOut: number;
  /** Playback speed multiplier. */
  speed: number;
  /**
   * Time-remap curve: keyframed speed multiplier over clip-local seconds.
   * Empty = flat clip.speed. Effective speed(t) = clip.speed * eval(speedKfs, 1, t).
   */
  speedKfs: Keyframe[];
  /** Motion: position in % of frame (50,50 = centered), scale %, rotation deg, opacity %. */
  posX: number;
  posY: number;
  scale: number;
  rotation: number;
  opacity: number;
  kfs: MotionKfs;
  /** Crop in % of source dimension. */
  cropL: number;
  cropR: number;
  cropT: number;
  cropB: number;
  effects: EffectInstance[];
  text?: TextData;
  /** Vector masks (rect/ellipse) this clip owns. Effects target them via EffectInstance.mask. */
  masks: ClipMask[];
  /** Per-clip audio FX chain (EQ → compressor → gate). */
  audioFx: AudioFxInstance[];
  /** Auto-ducking role: dialogue ducks music sources while active. */
  duckRole: DuckRole;
  /**
   * When set, this clip is a nested sequence: it renders the referenced
   * sequence's timeline. in/out map to the sub-timeline's seconds.
   */
  nestId?: string;
}

export interface Asset {
  id: string;
  kind: "video" | "image" | "audio";
  name: string;
  /** Object URL for the uploaded file (revoked when removed). Empty when offline. */
  url: string;
  /** Full source duration in seconds. Images use a large trimmable window. */
  duration: number;
  /** Poster thumbnail (data URL). */
  thumb: string;
  /** Filmstrip thumbnails (data URLs). */
  filmstrip: string[];
  /** Normalized audio peaks, or null. */
  waveform: number[] | null;
  /** True when the file is not currently linked (project reloaded). */
  missing?: boolean;
}

export interface Marker {
  id: string;
  time: number;
  label: string;
}

export type OverlayPosition = "top" | "center" | "bottom";

export interface TextOverlay {
  id: string;
  text: string;
  start: number;
  end: number;
  position: OverlayPosition;
  size: number;
  color: string;
}

export interface BusState {
  muted: boolean;
  solo: boolean;
  /** 0–100 */
  volume: number;
}

export interface MixerState {
  buses: Record<BusId, BusState>;
  /** 0–150 */
  master: number;
  /** Auto-ducking: music sources duck while dialogue is active. */
  ducking: DuckingSettings;
  /** Per-bus audio FX chain. */
  busFx: Record<BusId, AudioFxInstance[]>;
  /** Per-bus ducking role. */
  busRole: Record<BusId, DuckRole>;
  /** Master limiter. */
  limiter: LimiterSettings;
}

export function defaultMixer(): MixerState {
  const bus = (): BusState => ({ muted: false, solo: false, volume: 100 });
  return {
    buses: { VA: bus(), A1: bus(), A2: bus() },
    master: 100,
    ducking: { enabled: false, amountDb: 8, attack: 0.15, release: 0.6 },
    busFx: { VA: [], A1: [], A2: [] },
    busRole: { VA: "none", A1: "none", A2: "none" },
    limiter: { enabled: true, threshold: -3 },
  };
}

export type TrackVis = Record<TrackId, { locked: boolean; visible: boolean; solo: boolean }>;

export function defaultTrackVis(): TrackVis {
  const v = (locked = false, visible = true, solo = false) => ({ locked, visible, solo });
  return { V3: v(), V2: v(), V1: v(), A1: v(), A2: v() };
}

/** A clip with its owning asset and computed timeline end. */
export interface ResolvedClip {
  clip: Clip;
  asset: Asset | null;
  start: number;
  end: number;
}

/** Timeline duration of a single clip, accounting for speed / time remapping. */
const durCache = new WeakMap<Clip, { sig: string; dur: number }>();
export function clipDuration(clip: Clip): number {
  const kfs = clip.speedKfs ?? [];
  const sig =
    kfs.length === 0
      ? `${clip.in}|${clip.out}|${clip.speed}`
      : `${clip.in}|${clip.out}|${clip.speed}|${JSON.stringify(kfs)}`;
  const hit = durCache.get(clip);
  if (hit && hit.sig === sig) return hit.dur;
  const dur = computeClipDuration(clip, kfs);
  durCache.set(clip, { sig, dur });
  return dur;
}

function computeClipDuration(clip: Clip, kfs: Keyframe[]): number {
  const srcLen = Math.max(0.01, clip.out - clip.in);
  if (kfs.length === 0) return Math.max(0.05, srcLen / Math.max(0.01, clip.speed));
  // Find timeline length T with ∫₀ᵀ speed(t) dt = srcLen (bisection).
  const target = srcLen;
  let lo = 0;
  let hi = Math.max(0.2, target / 0.05 + 1);
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (integrateSpeed(clip, kfs, mid) < target) lo = mid;
    else hi = mid;
  }
  return Math.max(0.05, (lo + hi) / 2);
}

/** Effective playback speed at clip-local time t (multiplier). */
export function speedAt(clip: Clip, localT: number): number {
  const s = clip.speed * evalKfs(clip.speedKfs, 1, Math.max(0, localT));
  return Math.max(0.05, Math.min(8, s));
}

function integrateSpeed(clip: Clip, kfs: Keyframe[], T: number): number {
  if (T <= 0) return 0;
  const N = 64;
  const dt = T / N;
  let acc = 0;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) * dt;
    const s = clip.speed * evalKfs(kfs, 1, t);
    acc += Math.max(0.05, Math.min(8, s)) * dt;
  }
  return acc;
}

/**
 * Frame-accurate source media time for clip-local timeline time t.
 * Inverts the time-remap curve by numerical integration.
 */
export function sourceTimeAt(clip: Clip, localT: number): number {
  const kfs = clip.speedKfs ?? [];
  if (kfs.length === 0)
    return clip.in + Math.max(0, localT) * clip.speed;
  return clip.in + integrateSpeed(clip, kfs, Math.max(0, localT));
}

export function clipEnd(clip: Clip): number {
  return clip.start + clipDuration(clip);
}

export function resolveClips(clips: Clip[], assets: Asset[]): ResolvedClip[] {
  const byId = new Map(assets.map((a) => [a.id, a]));
  return clips.map((clip) => ({
    clip,
    asset: clip.assetId ? (byId.get(clip.assetId) ?? null) : null,
    start: clip.start,
    end: clipEnd(clip),
  }));
}

export function totalDuration(clips: Clip[]): number {
  let t = 0;
  for (const c of clips) t = Math.max(t, clipEnd(c));
  return t;
}

/** Clips on a track active at time t, sorted by start. */
export function clipsAt(
  items: ResolvedClip[],
  track: TrackId,
  t: number,
): ResolvedClip[] {
  return items
    .filter((it) => it.clip.track === track && t >= it.start && t < it.end)
    .sort((a, b) => a.start - b.start);
}

/** The topmost (latest-starting) active clip on a track at t. */
export function topClipAt(
  items: ResolvedClip[],
  track: TrackId,
  t: number,
): ResolvedClip | null {
  const list = clipsAt(items, track, t);
  return list.length > 0 ? list[list.length - 1] : null;
}

/** Previous clip on the same track whose end is adjacent to the given clip's start. */
export function previousAdjacent(
  items: ResolvedClip[],
  item: ResolvedClip,
  eps = 0.03,
): ResolvedClip | null {
  let best: ResolvedClip | null = null;
  for (const it of items) {
    if (it.clip.track !== item.clip.track || it.clip.id === item.clip.id)
      continue;
    if (Math.abs(it.end - item.start) <= eps) {
      if (!best || it.end > best.end) best = it;
    }
  }
  return best;
}

/** Does the [start, end) range overlap any other clip on the same track? */
export function overlapsTrack(
  clips: Clip[],
  track: TrackId,
  start: number,
  end: number,
  ignoreId?: string,
): boolean {
  for (const c of clips) {
    if (c.track !== track || c.id === ignoreId) continue;
    const e = clipEnd(c);
    if (start < e - 1e-6 && end > c.start + 1e-6) return true;
  }
  return false;
}

/** Nearest snap candidate among clip edges, markers and playhead. */
export function snapTime(
  candidates: number[],
  t: number,
  pxPerSec: number,
  thresholdPx = 8,
): number | null {
  const th = thresholdPx / Math.max(1, pxPerSec);
  let best: number | null = null;
  let bestD = th;
  for (const c of candidates) {
    const d = Math.abs(c - t);
    if (d <= bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** MM:SS:FF (30fps) for durations. */
export function formatTime(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const frames = Math.floor((s % 1) * 30);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(m)}:${pad(sec)}:${pad(frames)}`;
}

/** HH:MM:SS:FF timecode for the program monitor. */
export function formatTimecode(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const frames = Math.floor((s % 1) * 30);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(sec)}:${pad(frames)}`;
}

let counter = 0;
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

export const TEXT_FONTS = [
  "Inter, system-ui, sans-serif",
  "Georgia, serif",
  "Impact, sans-serif",
  "Courier New, monospace",
  "Trebuchet MS, sans-serif",
  "Verdana, sans-serif",
];

/* ---------------- vector masks ---------------- */

/** A vector mask owned by a clip. Geometry is % of frame; keyframable. */
export interface ClipMask {
  id: string;
  name: string;
  shape: "rect" | "ellipse";
  invert: boolean;
  /** Edge feather, px at 1080p. */
  feather: number;
  /** 0–100 */
  opacity: number;
  /** Center, % of frame. */
  posX: number;
  posY: number;
  /** Width, % of frame width. */
  size: number;
  /** width / height */
  aspect: number;
  /** degrees */
  rotation: number;
  kfs: {
    x?: Keyframe[];
    y?: Keyframe[];
    size?: Keyframe[];
    rotation?: Keyframe[];
  };
}

export interface ResolvedMask {
  shape: "rect" | "ellipse";
  invert: boolean;
  feather: number;
  opacity: number;
  posX: number;
  posY: number;
  size: number;
  aspect: number;
  rotation: number;
}

export function makeMask(shape: "rect" | "ellipse", name?: string): ClipMask {
  return {
    id: uid("mask"),
    name: name ?? (shape === "rect" ? "Rectangle" : "Ellipse"),
    shape,
    invert: false,
    feather: 40,
    opacity: 100,
    posX: 50,
    posY: 50,
    size: 30,
    aspect: 1,
    rotation: 0,
    kfs: {},
  };
}

/** Evaluate mask geometry at clip-local time t. */
export function evalMask(m: ClipMask, localT: number): ResolvedMask {
  return {
    shape: m.shape,
    invert: m.invert,
    feather: Math.max(0, m.feather),
    opacity: Math.max(0, Math.min(100, m.opacity)),
    posX: evalKfs(m.kfs.x, m.posX, localT),
    posY: evalKfs(m.kfs.y, m.posY, localT),
    size: Math.max(0.5, evalKfs(m.kfs.size, m.size, localT)),
    aspect: Math.max(0.05, m.aspect),
    rotation: evalKfs(m.kfs.rotation, m.rotation, localT),
  };
}

/* ---------------- audio FX ---------------- */

export type DuckRole = "none" | "dialogue" | "music";

export interface DuckingSettings {
  enabled: boolean;
  /** dB of reduction applied to music while dialogue is active */
  amountDb: number;
  /** seconds */
  attack: number;
  /** seconds */
  release: number;
}

export interface LimiterSettings {
  enabled: boolean;
  /** dBFS ceiling */
  threshold: number;
}

export type AudioFxType = "eq" | "compressor" | "gate";

export interface AudioFxInstance {
  id: string;
  type: AudioFxType;
  enabled: boolean;
  params: Record<string, number>;
}

export const AUDIO_FX_DEFS: {
  type: AudioFxType;
  label: string;
  params: EffectParamDef[];
}[] = [
  {
    type: "eq",
    label: "3-Band EQ",
    params: [
      { key: "low", label: "Low (dB)", min: -24, max: 24, step: 0.5, def: 0 },
      { key: "mid", label: "Mid (dB)", min: -24, max: 24, step: 0.5, def: 0 },
      { key: "high", label: "High (dB)", min: -24, max: 24, step: 0.5, def: 0 },
    ],
  },
  {
    type: "compressor",
    label: "Compressor",
    params: [
      { key: "threshold", label: "Threshold (dB)", min: -60, max: 0, step: 1, def: -18 },
      { key: "ratio", label: "Ratio", min: 1, max: 20, step: 0.5, def: 3 },
      { key: "attack", label: "Attack (s)", min: 0.001, max: 1, step: 0.005, def: 0.01 },
      { key: "release", label: "Release (s)", min: 0.01, max: 1, step: 0.01, def: 0.25 },
      { key: "knee", label: "Knee (dB)", min: 0, max: 40, step: 1, def: 12 },
      { key: "makeup", label: "Makeup (dB)", min: 0, max: 24, step: 0.5, def: 0 },
    ],
  },
  {
    type: "gate",
    label: "Noise Gate",
    params: [
      { key: "threshold", label: "Threshold (dB)", min: -100, max: 0, step: 1, def: -45 },
      { key: "attack", label: "Attack (s)", min: 0.001, max: 0.5, step: 0.005, def: 0.005 },
      { key: "release", label: "Release (s)", min: 0.01, max: 1, step: 0.01, def: 0.2 },
    ],
  },
];

export function makeAudioFx(type: AudioFxType): AudioFxInstance {
  const def = AUDIO_FX_DEFS.find((d) => d.type === type)!;
  const params: Record<string, number> = {};
  for (const p of def.params) params[p.key] = p.def;
  return { id: uid("afx"), type, enabled: true, params };
}

/* ---------------- nested sequences ---------------- */

/** A sub-timeline that nest clips reference. sequences[0] is the main timeline. */
export interface Sequence {
  id: string;
  name: string;
  clips: Clip[];
}

export function makeSequence(name: string): Sequence {
  return { id: uid("seq"), name, clips: [] };
}

/**
 * A clip flattened out of nested sequences: timeline start adjusted,
 * volume scaled through the nest chain, unique playback key.
 */
export interface FlatClip {
  clip: Clip;
  /** Unique key for media-element pooling across nest levels. */
  key: string;
  /** Volume multiplier accumulated through nest parents (1 = none). */
  volScale: number;
}

/**
 * Expand nest clips recursively into plain clips (for audio graphs and
 * export mixing). Cycle-guarded: a sequence that references itself or an
 * ancestor is skipped. DOM-free.
 */
export function flattenTimeline(
  clips: Clip[],
  sequences: Sequence[],
  maxDepth = 8,
): FlatClip[] {
  const byId = new Map(sequences.map((s) => [s.id, s]));
  const out: FlatClip[] = [];
  const visit = (
    list: Clip[],
    startOff: number,
    volScale: number,
    keyPrefix: string,
    stack: string[],
    depth: number,
  ) => {
    if (depth > maxDepth) return;
    for (const c of list) {
      const key = keyPrefix ? `${keyPrefix}>${c.id}` : c.id;
      if (c.nestId) {
        const seq = byId.get(c.nestId);
        if (!seq || stack.includes(seq.id)) continue; // missing or cyclic
        visit(
          seq.clips,
          startOff + c.start,
          volScale * (c.volume / 100),
          key,
          [...stack, seq.id],
          depth + 1,
        );
      } else {
        out.push({
          clip: { ...c, start: c.start + startOff },
          key,
          volScale,
        });
      }
    }
  };
  visit(clips, 0, 1, "", [], 0);
  return out;
}

/** Timeline duration of a sequence's own clips. */
export function sequenceDuration(seq: Sequence): number {
  return totalDuration(seq.clips);
}
