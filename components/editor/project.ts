"use client";

import type {
  Asset,
  AudioFxInstance,
  BusId,
  Clip,
  ClipTransition,
  EffectInstance,
  Marker,
  MixerState,
  Sequence,
  TextOverlay,
  TrackVis,
} from "./types";
import { BUS_IDS, defaultMixer, defaultTrackVis, uid } from "./types";

/** Serializable project file. Asset URLs are never stored — media relinks by name. */
export interface ProjectFile {
  version: 2;
  name: string;
  canvas: "720p" | "1080p";
  clips: Clip[];
  transitions: ClipTransition[];
  markers: Marker[];
  captions: TextOverlay[];
  mixer: MixerState;
  trackVis: TrackVis;
  sequences: Sequence[];
  assets: {
    id: string;
    kind: Asset["kind"];
    name: string;
    duration: number;
    thumb: string;
  }[];
}

export interface ProjectState {
  name: string;
  canvas: "720p" | "1080p";
  clips: Clip[];
  transitions: ClipTransition[];
  markers: Marker[];
  captions: TextOverlay[];
  mixer: MixerState;
  trackVis: TrackVis;
  sequences: Sequence[];
  assets: Asset[];
}

export const AUTOSAVE_KEY = "clipmint-project-autosave-v1";

export function serializeProject(
  s: ProjectState,
  assets: Asset[],
): ProjectFile {
  return {
    version: 2,
    name: s.name,
    canvas: s.canvas,
    clips: s.clips,
    transitions: s.transitions,
    markers: s.markers,
    captions: s.captions,
    mixer: s.mixer,
    trackVis: s.trackVis,
    sequences: s.sequences,
    assets: assets.map((a) => ({
      id: a.id,
      kind: a.kind,
      name: a.name,
      duration: a.duration,
      thumb: a.thumb,
    })),
  };
}

function placeholderAsset(a: ProjectFile["assets"][number]): Asset {
  return {
    id: a.id,
    kind: a.kind,
    name: a.name,
    url: "",
    duration: a.duration,
    thumb: a.thumb,
    filmstrip: a.thumb ? [a.thumb] : [],
    waveform: null,
    missing: true,
  };
}

/** Normalize one clip from any older project version. */
function normalizeClip(c: Clip): Clip {
  return {
    ...c,
    volKfs: c.volKfs ?? [],
    fadeIn: c.fadeIn ?? 0,
    fadeOut: c.fadeOut ?? 0,
    speed: c.speed ?? 1,
    speedKfs: c.speedKfs ?? [],
    posX: c.posX ?? 50,
    posY: c.posY ?? 50,
    scale: c.scale ?? 100,
    rotation: c.rotation ?? 0,
    opacity: c.opacity ?? 100,
    kfs: c.kfs ?? {},
    cropL: c.cropL ?? 0,
    cropR: c.cropR ?? 0,
    cropT: c.cropT ?? 0,
    cropB: c.cropB ?? 0,
    effects: (c.effects ?? []).map(
      (e): EffectInstance => ({ ...e, mask: e.mask ?? null }),
    ),
    masks: c.masks ?? [],
    audioFx: c.audioFx ?? [],
    duckRole: c.duckRole ?? "none",
  };
}

/** Normalize the mixer from any older project version. */
function normalizeMixer(m: MixerState | undefined): MixerState {
  const d = defaultMixer();
  if (!m) return d;
  const buses = { ...d.buses };
  for (const b of BUS_IDS) buses[b] = { ...d.buses[b], ...(m.buses?.[b] ?? {}) };
  return {
    ...d,
    ...m,
    buses,
    ducking: { ...d.ducking, ...(m.ducking ?? {}) },
    busFx: (m.busFx ?? d.busFx) as Record<BusId, AudioFxInstance[]>,
    busRole: { ...d.busRole, ...(m.busRole ?? {}) },
    limiter: { ...d.limiter, ...(m.limiter ?? {}) },
  };
}

/** Rebuild editor state from a project file. Media starts offline (missing). */
export function deserializeProject(p: ProjectFile): ProjectState {
  const clips: Clip[] = (p.clips ?? []).map(normalizeClip);
  const sequences: Sequence[] = (p.sequences ?? []).map((s) => ({
    ...s,
    clips: (s.clips ?? []).map(normalizeClip),
  }));
  return {
    name: typeof p.name === "string" ? p.name : "Untitled project",
    canvas: p.canvas === "1080p" ? "1080p" : "720p",
    clips,
    transitions: p.transitions ?? [],
    markers: p.markers ?? [],
    captions: p.captions ?? [],
    mixer: normalizeMixer(p.mixer),
    trackVis: p.trackVis ?? defaultTrackVis(),
    sequences,
    assets: (p.assets ?? []).map(placeholderAsset),
  };
}

export function downloadProject(s: ProjectState, assets: Asset[]): void {
  const blob = new Blob([JSON.stringify(serializeProject(s, assets), null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safe = (s.name || "clipmint-project").replace(/[^\w\- ]+/g, "").trim() || "clipmint-project";
  a.download = `${safe}.clipmint.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function parseProjectFile(text: string): ProjectState {
  const p = JSON.parse(text) as ProjectFile;
  const v = (p as { version?: number } | null)?.version;
  if (!p || (v !== 1 && v !== 2) || !Array.isArray(p.clips)) {
    throw new Error("That file is not a valid ClipMint project.");
  }
  return deserializeProject(p);
}

/** Store autosave (assets without URLs). */
export function writeAutosave(s: ProjectState, assets: Asset[]): void {
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serializeProject(s, assets)));
  } catch {
    /* storage full or unavailable — non-fatal */
  }
}

export function readAutosave(): ProjectState | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as ProjectFile;
    const v = (p as { version?: number } | null)?.version;
    if (!p || (v !== 1 && v !== 2)) return null;
    const st = deserializeProject(p);
    if (st.clips.length === 0 && st.assets.length === 0) return null;
    return st;
  } catch {
    return null;
  }
}

export function clearAutosave(): void {
  try {
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch {
    /* ignore */
  }
}

/** Fresh ids so a pasted project never collides with live ids. */
export function freshIdsForImport(s: ProjectState): ProjectState {
  const assetMap = new Map<string, string>();
  const assets = s.assets.map((a) => {
    const nid = uid("asset");
    assetMap.set(a.id, nid);
    return { ...a, id: nid };
  });
  const clipMap = new Map<string, string>();
  const clips = s.clips.map((c) => {
    const nid = uid("clip");
    clipMap.set(c.id, nid);
    return {
      ...c,
      id: nid,
      assetId: c.assetId ? (assetMap.get(c.assetId) ?? null) : null,
    };
  });
  const transitions = s.transitions.map((t) => ({
    ...t,
    id: uid("tr"),
    clipId: clipMap.get(t.clipId) ?? t.clipId,
  }));
  const captions = s.captions.map((o) => ({ ...o, id: uid("ov") }));
  const markers = s.markers.map((m) => ({ ...m, id: uid("mk") }));
  const seqMap = new Map<string, string>();
  const sequences = (s.sequences ?? []).map((sq) => {
    const nsq = uid("seq");
    seqMap.set(sq.id, nsq);
    return { ...sq, id: nsq, clips: [] as typeof sq.clips };
  });
  // Remap clip ids inside sequences and nest references.
  for (let i = 0; i < sequences.length; i++) {
    const src = (s.sequences ?? [])[i];
    sequences[i].clips = src.clips.map((c) => {
      const nid = uid("clip");
      clipMap.set(c.id, nid);
      return {
        ...c,
        id: nid,
        assetId: c.assetId ? (assetMap.get(c.assetId) ?? null) : null,
      };
    });
  }
  const remapNest = (c: (typeof clips)[number]) =>
    c.nestId ? { ...c, nestId: seqMap.get(c.nestId) ?? c.nestId } : c;
  return {
    ...s,
    assets,
    clips: clips.map(remapNest),
    transitions: transitions.map((t) => ({ ...t, clipId: clipMap.get(t.clipId) ?? t.clipId })),
    captions,
    markers,
    sequences: sequences.map((sq) => ({ ...sq, clips: sq.clips.map(remapNest) })),
  };
}
