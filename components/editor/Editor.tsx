"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type {
  Asset,
  BusId,
  BusState,
  Clip,
  ClipTransition,
  EffectType,
  Keyframe,
  Marker,
  MixerState,
  Sequence,
  TextOverlay,
  TrackId,
  TrackVis,
  TransitionType,
} from "./types";import {
  TRACK_ORDER,
  clipDuration,
  clipEnd,
  defaultMixer,
  defaultTrackVis,
  formatTime,
  formatTimecode,
  isVideoTrack,
  makeEffect,
  makeSequence,
  overlapsTrack,
  previousAdjacent,
  resolveClips,
  sequenceDuration,
  sourceTimeAt,
  totalDuration,
  uid,
} from "./types";
import { loadAsset, revokeAsset } from "./media";
import { VideoEngine, makeClipForAsset, makeTextClip, makeAdjustmentClip } from "./engine";
import {
  clearAutosave,
  downloadProject,
  freshIdsForImport,
  parseProjectFile,
  readAutosave,
  writeAutosave,
  type ProjectState,
} from "./project";
import Timeline, { type Tool } from "./Timeline";
import SequencesPanel from "./SequencesPanel";
import BinPanel from "./BinPanel";
import SourceMonitor, { type SourceTimeApi } from "./SourceMonitor";
import EffectControls from "./EffectControls";
import {
  clampClipSpeed,
  firstFreeSlotPure,
  nextShuttleSpeed,
  overlappingClipIds,
  shuttleLabel,
  sourceRangeFor,
  targetTrackForAsset,
} from "./ui5";
import LibraryPanel from "./LibraryPanel";
import MixerPanel from "./MixerPanel";
import CaptionsPanel from "./CaptionsPanel";
import LooksPanel from "./LooksPanel";
import ScopesPanel from "./ScopesPanel";
import ExportDialog, { type ExportJob, type ExportJobConfig } from "./ExportDialog";
import { renderMP4, renderWAV, MP4_QUALITIES, webCodecsAvailable } from "./exporter";
import { renderGIF } from "./gifExporter";
import { makeLookEffects, type LookDef } from "./looks";
import { segmentsToCaptions } from "./transcribe";
import type { TranscribeControls } from "./transcribe";
/* ---- ClipMint 6.0: titles, voiceover ---- */
import TitlesPanel from "./TitlesPanel";
import VoiceoverPanel, { speakVoiceover } from "./VoiceoverPanel";
import { titlePresetClip, makeIntroClip } from "./titleTemplates";
import {
  cueShouldFire,
  makeVoiceoverCue,
  sanitizeVoiceoverSettings,
  type VoiceoverCue,
  type VoiceoverSettings,
} from "./voiceover";
/* ---- ClipMint 5.0 integrations (coordinator) ---- */
import SponsoredSection from "@/components/SponsoredSection";
import RewardGate from "./RewardGate";
import TranscriptPanel from "./TranscriptPanel";
import { rangesToRippleDelete } from "./textedit";
import { deleteRangesFromCaptions } from "./captions";
import { analyzeReframe, mapKfsToClipLocal } from "./reframe";
import { estimateStabilization } from "./stabilize";

const CANVAS_SIZES = {
  "720p": { w: 1280, h: 720 },
  "1080p": { w: 1920, h: 1080 },
} as const;
type CanvasSizeKey = keyof typeof CANVAS_SIZES;

interface Snapshot {
  clips: Clip[];
  sequences: Sequence[];
  seqPath: string[];
  transitions: ClipTransition[];
  markers: Marker[];
  captions: TextOverlay[];
  mixer: MixerState;
  trackVis: TrackVis;
}

type LeftTab = "project" | "control" | "effects" | "looks" | "scopes" | "audio" | "captions" | "transcript" | "sequences" | "titles" | "voiceover";

const TABS: { id: LeftTab; label: string }[] = [
  { id: "project", label: "Project" },
  { id: "control", label: "Effect Controls" },
  { id: "effects", label: "Effects" },
  { id: "looks", label: "Looks" },
  { id: "scopes", label: "Scopes" },
  { id: "audio", label: "Audio" },
  { id: "captions", label: "Captions" },
  { id: "transcript", label: "Transcript" },
  { id: "sequences", label: "Sequences" },
  { id: "titles", label: "Titles" },
  { id: "voiceover", label: "Voiceover" },
];

function IconPlay() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
      <path d="M3 1.8v10.4c0 .8.9 1.3 1.6.9l8-5.2c.6-.4.6-1.4 0-1.8l-8-5.2c-.7-.4-1.6.1-1.6.9z" />
    </svg>
  );
}
function IconPause() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
      <rect x="2.5" y="2" width="3.2" height="10" rx="1" />
      <rect x="8.3" y="2" width="3.2" height="10" rx="1" />
    </svg>
  );
}
function IconStop() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
      <rect x="1.5" y="1.5" width="9" height="9" rx="1.5" />
    </svg>
  );
}

export default function Editor() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [mainClips, setMainClips] = useState<Clip[]>([]);
  const [sequences, setSequences] = useState<Sequence[]>([]);
  /** Breadcrumb path of open nested sequences (ids, outermost first). Empty = main timeline. */
  const [seqPath, setSeqPath] = useState<string[]>([]);
  const activeSeqId = seqPath.length > 0 ? seqPath[seqPath.length - 1] : null;
  const [perfScale, setPerfScale] = useState<1 | 0.5 | 0.25>(1);
  const activeSeqIdRef = useRef<string | null>(null);
  activeSeqIdRef.current = activeSeqId;
  const seqPathRef = useRef<string[]>([]);
  seqPathRef.current = seqPath;
  /**
   * Stable clip setter that routes into the visible timeline: the main
   * timeline or the open nested sequence. Every mutation uses the functional
   * form, so existing handlers work unchanged.
   */
  const setClips: React.Dispatch<React.SetStateAction<Clip[]>> = useCallback((action) => {
    const target = activeSeqIdRef.current;
    if (!target) {
      setMainClips(action);
      return;
    }
    setSequences((prev) =>
      prev.map((sq) =>
        sq.id === target
          ? { ...sq, clips: typeof action === "function" ? (action as (c: Clip[]) => Clip[])(sq.clips) : action }
          : sq,
      ),
    );
  }, []);
  const [transitions, setTransitions] = useState<ClipTransition[]>([]);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [captions, setCaptions] = useState<TextOverlay[]>([]);
  const [mixer, setMixer] = useState<MixerState>(() => defaultMixer());
  const [trackVis, setTrackVis] = useState<TrackVis>(() => defaultTrackVis());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [snapOn, setSnapOn] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [pxPerSec, setPxPerSec] = useState(60);
  const [canvasSize, setCanvasSize] = useState<CanvasSizeKey>("720p");
  const [projectName, setProjectName] = useState("Untitled project");
  const [leftTab, setLeftTab] = useState<LeftTab>("project");
  const [exporting, setExporting] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  /** Reward-gate stash: a finished render waiting for ad-watch unlock before download. */
  const [gatedJob, setGatedJob] = useState<{ jobId: string; url: string; name: string; ext: string } | null>(null);
  const [queueRunning, setQueueRunning] = useState(false);
  const queueAbortRef = useRef<AbortController | null>(null);
  const [exportProgress, setExportProgress] = useState(0);
  const [loadingCount, setLoadingCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [uiTime, setUiTime] = useState(0);
  /* ---------- ClipMint 6.0: voiceover preview cues (preview-only) ---------- */
  const [voCues, setVoCues] = useState<VoiceoverCue[]>([]);
  const voFiredRef = useRef<Set<string>>(new Set());
  const voPlaySessionRef = useRef(0);

  /* ---------- ClipMint 5.0 UI state ---------- */
  /** Asset previewed in the Source Monitor. */
  const [sourceAssetId, setSourceAssetId] = useState<string | null>(null);
  /** Source Monitor in/out marks (seconds into the asset). */
  const [sourceIn, setSourceIn] = useState<number | null>(null);
  const [sourceOut, setSourceOut] = useState<number | null>(null);
  /** Clipboard for cut/copy/paste of timeline clips. */
  const [clipboard, setClipboard] = useState<Clip | null>(null);
  /** Resizable panel sizes. */
  const [leftPanelW, setLeftPanelW] = useState(300);
  const [timelineH, setTimelineH] = useState(340);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  /** J/K/L shuttle multiplier, consumed by the playback loop. 0 = stopped. */
  const speedRef = useRef(0);
  const [shuttleSpeed, setShuttleSpeed] = useState(0);
  /** Source Monitor time accessor for the I/O keyboard shortcuts. */
  const sourceApiRef = useRef<SourceTimeApi | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<VideoEngine | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const projectFileRef = useRef<HTMLInputElement>(null);

  const canvasSizeRef = useRef(canvasSize);
  canvasSizeRef.current = canvasSize;
  const perfScaleRef = useRef(perfScale);
  perfScaleRef.current = perfScale;
  const playheadTimeRef = useRef(0);
  const pxPerSecRef = useRef(pxPerSec);
  const mainClipsRef = useRef(mainClips);
  const sequencesRef = useRef(sequences);
  const transitionsRef = useRef(transitions);
  const markersRef = useRef(markers);
  const captionsRef = useRef(captions);
  const mixerRef = useRef(mixer);
  const trackVisRef = useRef(trackVis);
  const assetsRef = useRef(assets);
  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);
  const exportRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const finishExportRef = useRef<() => void>(() => undefined);

  pxPerSecRef.current = pxPerSec;
  mainClipsRef.current = mainClips;
  sequencesRef.current = sequences;
  transitionsRef.current = transitions;
  markersRef.current = markers;
  captionsRef.current = captions;
  mixerRef.current = mixer;
  trackVisRef.current = trackVis;
  assetsRef.current = assets;

  // Visible timeline: main, or the open nested sequence.
  const activeSeq = activeSeqId ? (sequences.find((sq) => sq.id === activeSeqId) ?? null) : null;
  const clips = activeSeq ? activeSeq.clips : mainClips;
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const items = useMemo(() => resolveClips(clips, assets), [clips, assets]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const total = totalDuration(clips);
  const totalRef = useRef(total);
  totalRef.current = total;

  const selectedClip = clips.find((c) => c.id === selectedId) ?? null;
  const selectedTransition = selectedClip
    ? transitions.find((t) => t.clipId === selectedClip.id)
    : undefined;

  /* ---------- engine lifecycle ---------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new VideoEngine(canvas);
    engineRef.current = engine;
    const cs = CANVAS_SIZES[canvasSizeRef.current];
    engine.setFullSize(cs.w, cs.h);
    engine.setPreviewScale(perfScaleRef.current);
    // Restore autosaved project (media comes back offline).
    const saved = readAutosave();
    if (saved) {
      applyProjectState(saved);
      const missing = saved.assets.filter((a) => a.missing).length;
      if (missing > 0) {
        setNotice(
          `Restored autosave — ${missing} media file${missing === 1 ? " is" : "s are"} offline. Use Relink in the Project tab.`,
        );
      } else if (saved.clips.length > 0) {
        setNotice("Restored autosave.");
      }
    }
    return () => {
      engine.dispose();
      engineRef.current = null;
      for (const a of assetsRef.current) revokeAsset(a);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderEnv = useCallback(
    () => ({
      items: itemsRef.current,
      captions: captionsRef.current,
      transitions: activeSeqIdRef.current ? [] : transitionsRef.current,
      trackVis: trackVisRef.current,
      mixer: mixerRef.current,
      sequences: sequencesRef.current,
      assets: assetsRef.current,
    }),
    [],
  );

  const positionPlayhead = useCallback((t: number) => {
    const el = playheadRef.current;
    if (el) el.style.transform = `translateX(${t * pxPerSecRef.current}px)`;
  }, []);

  const renderOnce = useCallback(
    (t: number) => {
      engineRef.current?.render(t, renderEnv());
    },
    [renderEnv],
  );

  const seek = useCallback(
    (t: number) => {
      const clamped = Math.max(0, Math.min(totalRef.current, t));
      playheadTimeRef.current = clamped;
      renderOnce(clamped);
      positionPlayhead(clamped);
      setUiTime(clamped);
    },
    [renderOnce, positionPlayhead],
  );

  /* ---------- playback loop ---------- */
  useEffect(() => {
    if (!playing) return;
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPlaying(true);
    let raf = 0;
    let last = performance.now();
    let uiAcc = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // J/K/L shuttle multiplier (1 during real-time export so the file stays in sync).
      const rate = exportRef.current ? 1 : speedRef.current;
      const totalDur = totalRef.current;
      let t = playheadTimeRef.current + dt * rate;
      if (t >= totalDur) {
        t = totalDur;
        playheadTimeRef.current = t;
        engine.render(t, renderEnv());
        positionPlayhead(t);
        setUiTime(t);
        speedRef.current = 0;
        setShuttleSpeed(0);
        if (exportRef.current) finishExportRef.current();
        else setPlaying(false);
        return;
      }
      if (t <= 0) {
        // Reverse shuttle hit the start: park at 0 and stop.
        t = 0;
        playheadTimeRef.current = t;
        engine.render(t, renderEnv());
        positionPlayhead(t);
        setUiTime(t);
        speedRef.current = 0;
        setShuttleSpeed(0);
        setPlaying(false);
        return;
      }
      playheadTimeRef.current = t;
      engine.render(t, renderEnv());
      positionPlayhead(t);
      uiAcc += dt;
      if (uiAcc > 0.12) {
        uiAcc = 0;
        setUiTime(t);
        if (exportRef.current && totalDur > 0) setExportProgress(t / totalDur);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      engine.setPlaying(false);
    };
  }, [playing, positionPlayhead, renderEnv]);

  /* ---------- history ---------- */
  const snapshot = useCallback(
    (): Snapshot => ({
      clips: mainClipsRef.current,
      sequences: sequencesRef.current,
      seqPath: [...seqPathRef.current],
      transitions: transitionsRef.current,
      markers: markersRef.current,
      captions: captionsRef.current,
      mixer: mixerRef.current,
      trackVis: trackVisRef.current,
    }),
    [],
  );

  const pushHistory = useCallback(() => {
    undoRef.current.push(JSON.stringify(snapshot()));
    if (undoRef.current.length > 80) undoRef.current.shift();
    redoRef.current = [];
  }, [snapshot]);

  const restoreSnapshot = useCallback((s: Snapshot) => {
    setMainClips(s.clips);
    setSequences(s.sequences ?? []);
    setSeqPath(s.seqPath ?? []);
    setTransitions(s.transitions);
    setMarkers(s.markers);
    setCaptions(s.captions);
    setMixer(s.mixer);
    setTrackVis(s.trackVis);
    setSelectedId(null);
  }, []);

  const undo = useCallback(() => {
    const s = undoRef.current.pop();
    if (!s) return;
    redoRef.current.push(JSON.stringify(snapshot()));
    restoreSnapshot(JSON.parse(s) as Snapshot);
  }, [snapshot, restoreSnapshot]);

  const redo = useCallback(() => {
    const s = redoRef.current.pop();
    if (!s) return;
    undoRef.current.push(JSON.stringify(snapshot()));
    restoreSnapshot(JSON.parse(s) as Snapshot);
  }, [snapshot, restoreSnapshot]);

  /* ---------- project state ---------- */
  const applyProjectState = useCallback(
    (s: ProjectState) => {
      setProjectName(s.name);
      setCanvasSize(s.canvas);
      const cs0 = CANVAS_SIZES[s.canvas];
      engineRef.current?.setFullSize(cs0.w, cs0.h);
      setAssets(s.assets);
      setMainClips(s.clips);
      setSequences(s.sequences ?? []);
      setSeqPath([]);
      setTransitions(s.transitions);
      setMarkers(s.markers);
      setCaptions(s.captions);
      setMixer(s.mixer);
      setTrackVis(s.trackVis);
      setSelectedId(null);
      undoRef.current = [];
      redoRef.current = [];
      window.setTimeout(() => seek(0), 50);
    },
    [seek],
  );

  // Autosave (debounced).
  useEffect(() => {
    const t = window.setTimeout(() => {
      writeAutosave(
        {
          name: projectName,
          canvas: canvasSize,
          clips: mainClips,
          sequences,
          transitions,
          markers,
          captions,
          mixer,
          trackVis,
          assets,
        },
        assets,
      );
    }, 1200);
    return () => window.clearTimeout(t);
  }, [clips, transitions, markers, captions, mixer, trackVis, projectName, canvasSize, assets]);

  const newProject = useCallback(() => {
    if (!window.confirm("Start a new project? Unsaved changes will be lost.")) return;
    clearAutosave();
    for (const a of assetsRef.current) revokeAsset(a);
    setAssets([]);
    setMainClips([]);
    setSequences([]);
    setSeqPath([]);
    setTransitions([]);
    setMarkers([]);
    setCaptions([]);
    setMixer(defaultMixer());
    setTrackVis(defaultTrackVis());
    setSelectedId(null);
    setProjectName("Untitled project");
    setSourceAssetId(null);
    setSourceIn(null);
    setSourceOut(null);
    setClipboard(null);
    undoRef.current = [];
    redoRef.current = [];
    seek(0);
  }, [seek]);

  const openProjectFile = useCallback(
    async (f: File) => {
      try {
        const text = await f.text();
        const st = freshIdsForImport(parseProjectFile(text));
        applyProjectState(st);
        const missing = st.assets.filter((a) => a.missing).length;
        setNotice(
          missing > 0
            ? `Project loaded — ${missing} media file${missing === 1 ? " is" : "s are"} offline. Use Relink in the Project tab.`
            : "Project loaded.",
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Could not open that file.");
      }
    },
    [applyProjectState],
  );

  /* ---------- clip mutations ---------- */
  const firstFreeSlot = useCallback((track: TrackId, t: number, dur: number): number => {
    return firstFreeSlotPure(clipsRef.current, track, t, dur);
  }, []);

  const updateClip = useCallback((id: string, fn: (c: Clip) => Clip) => {
    setClips((prev) => prev.map((c) => (c.id === id ? fn(c) : c)));
  }, []);

  const editClip = useCallback(
    (id: string, fn: (c: Clip) => Clip) => {
      pushHistory();
      updateClip(id, fn);
    },
    [pushHistory, updateClip],
  );

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setLeftTab("control");
  }, []);

  const moveClip = useCallback(
    (id: string, start: number, track: TrackId): boolean => {
      const list = clipsRef.current;
      const c = list.find((x) => x.id === id);
      if (!c) return false;
      if (isVideoTrack(track) && c.kind === "audio") return false;
      if (!isVideoTrack(track) && c.kind !== "audio") return false;
      if (trackVisRef.current[track].locked) return false;
      const dur = clipDuration(c);
      const s = Math.max(0, start);
      if (overlapsTrack(list, track, s, s + dur, id)) return false;
      setClips((prev) => prev.map((x) => (x.id === id ? { ...x, start: s, track } : x)));
      return true;
    },
    [],
  );

  const trimEdge = useCallback((id: string, edge: "in" | "out", edgeTime: number) => {
    setClips((prev) => {
      const c = prev.find((x) => x.id === id);
      if (!c) return prev;
      const asset = assetsRef.current.find((a) => a.id === c.assetId);
      const assetDur = asset && !asset.missing && asset.url ? asset.duration : 3600;
      const dur = clipDuration(c);
      let minStart = 0;
      let maxEnd = Infinity;
      for (const o of prev) {
        if (o.track !== c.track || o.id === c.id) continue;
        const oe = clipEnd(o);
        if (oe <= c.start + 1e-6) minStart = Math.max(minStart, oe);
        if (o.start >= c.start + dur - 1e-6) maxEnd = Math.min(maxEnd, o.start);
      }
      if (edge === "in") {
        const newStart = Math.max(minStart, Math.min(edgeTime, c.start + dur - 0.1));
        if (c.kind === "video" || c.kind === "audio") {
          const d = newStart - c.start;
          const newIn = Math.max(0, Math.min(c.in + d * c.speed, assetDur - 0.1));
          const actualD = (newIn - c.in) / c.speed;
          return prev.map((x) =>
            x.id === id ? { ...x, in: newIn, start: x.start + actualD } : x,
          );
        }
        const d = newStart - c.start;
        return prev.map((x) =>
          x.id === id
            ? { ...x, start: newStart, out: Math.max(x.in + 0.2, x.out - d) }
            : x,
        );
      }
      const newEnd = Math.max(c.start + 0.1, Math.min(edgeTime, maxEnd));
      if (c.kind === "video" || c.kind === "audio") {
        const newOut = Math.max(
          c.in + 0.1,
          Math.min(c.in + (newEnd - c.start) * c.speed, assetDur),
        );
        return prev.map((x) => (x.id === id ? { ...x, out: newOut } : x));
      }
      return prev.map((x) =>
        x.id === id ? { ...x, out: Math.max(x.in + 0.2, x.in + (newEnd - x.start)) } : x,
      );
    });
  }, []);

  const splitClipAt = useCallback(
    (clipId: string, t: number) => {
      const it = itemsRef.current.find((x) => x.clip.id === clipId);
      if (!it) return;
      if (trackVisRef.current[it.clip.track].locked) return;
      if (!(t > it.start + 0.04 && t < it.end - 0.04)) return;
      pushHistory();
      const localT = t - it.clip.start;
      const midSrc = sourceTimeAt(it.clip, localT);
      const shiftKfs = (kfs: Keyframe[] | undefined) =>
        kfs
          ?.map((k) => ({ t: k.t - localT, v: k.v }))
          .filter((k) => k.t >= -1e-6);
      const keepKfs = (kfs: Keyframe[] | undefined) =>
        kfs?.filter((k) => k.t <= localT + 1e-6);
      setClips((prev) => {
        const idx = prev.findIndex((c) => c.id === clipId);
        if (idx === -1) return prev;
        const c = prev[idx];
        const a: Clip = {
          ...c,
          out: midSrc,
          volKfs: c.volKfs.filter((k) => k.t <= localT + 1e-6),
          speedKfs: c.speedKfs.filter((k) => k.t <= localT + 1e-6),
          kfs: {
            x: keepKfs(c.kfs.x),
            y: keepKfs(c.kfs.y),
            scale: keepKfs(c.kfs.scale),
            rotation: keepKfs(c.kfs.rotation),
            opacity: keepKfs(c.kfs.opacity),
          },
        };
        const b: Clip = {
          ...c,
          id: uid("clip"),
          in: midSrc,
          start: t,
          volKfs: c.volKfs
            .map((k) => ({ t: k.t - localT, v: k.v }))
            .filter((k) => k.t >= -1e-6),
          speedKfs: c.speedKfs
            .map((k) => ({ t: k.t - localT, v: k.v, ease: k.ease, c1: k.c1, c2: k.c2 }))
            .filter((k) => k.t >= -1e-6),
          kfs: {
            x: shiftKfs(c.kfs.x),
            y: shiftKfs(c.kfs.y),
            scale: shiftKfs(c.kfs.scale),
            rotation: shiftKfs(c.kfs.rotation),
            opacity: shiftKfs(c.kfs.opacity),
          },
        };
        const next = [...prev];
        next.splice(idx, 1, a, b);
        return next;
      });
      setSelectedId(clipId);
    },
    [pushHistory],
  );

  /** Razor at the playhead across all unlocked tracks. */
  const razorAll = useCallback(() => {
    const t = playheadTimeRef.current;
    const targets = itemsRef.current.filter(
      (it) =>
        !trackVisRef.current[it.clip.track].locked &&
        t > it.start + 0.04 &&
        t < it.end - 0.04,
    );
    if (targets.length === 0) return;
    pushHistory();
    const ids = new Set(targets.map((x) => x.clip.id));
    setClips((prev) => {
      const next: Clip[] = [];
      for (const c of prev) {
        if (!ids.has(c.id)) {
          next.push(c);
          continue;
        }
        const localT = t - c.start;
        const midSrc = sourceTimeAt(c, localT);
        const shiftKfs = (kfs: Keyframe[] | undefined) =>
          kfs?.map((k) => ({ t: k.t - localT, v: k.v })).filter((k) => k.t >= -1e-6);
        const keepKfs = (kfs: Keyframe[] | undefined) =>
          kfs?.filter((k) => k.t <= localT + 1e-6);
        next.push(
          {
            ...c,
            out: midSrc,
            volKfs: c.volKfs.filter((k) => k.t <= localT + 1e-6),
            speedKfs: c.speedKfs.filter((k) => k.t <= localT + 1e-6),
            kfs: {
              x: keepKfs(c.kfs.x), y: keepKfs(c.kfs.y), scale: keepKfs(c.kfs.scale),
              rotation: keepKfs(c.kfs.rotation), opacity: keepKfs(c.kfs.opacity),
            },
          },
          {
            ...c,
            id: uid("clip"),
            in: midSrc,
            start: t,
            volKfs: c.volKfs.map((k) => ({ t: k.t - localT, v: k.v })).filter((k) => k.t >= -1e-6),
            speedKfs: c.speedKfs.map((k) => ({ t: k.t - localT, v: k.v, ease: k.ease, c1: k.c1, c2: k.c2 })).filter((k) => k.t >= -1e-6),
            kfs: {
              x: shiftKfs(c.kfs.x), y: shiftKfs(c.kfs.y), scale: shiftKfs(c.kfs.scale),
              rotation: shiftKfs(c.kfs.rotation), opacity: shiftKfs(c.kfs.opacity),
            },
          },
        );
      }
      return next;
    });
  }, [pushHistory]);

  const deleteClip = useCallback(
    (id?: string) => {
      const targetId = id ?? selectedId;
      if (!targetId) return;
      pushHistory();
      setClips((prev) => prev.filter((c) => c.id !== targetId));
      setTransitions((prev) => prev.filter((tr) => tr.clipId !== targetId));
      if (selectedId === targetId) setSelectedId(null);
    },
    [pushHistory, selectedId],
  );

  const rippleDelete = useCallback(() => {
    const c = clipsRef.current.find((x) => x.id === selectedId);
    if (!c) return;
    pushHistory();
    const dur = clipDuration(c);
    const end = c.start + dur;
    setClips((prev) =>
      prev
        .filter((x) => x.id !== c.id)
        .map((x) =>
          x.track === c.track && x.start >= end - 1e-6
            ? { ...x, start: Math.max(0, x.start - dur) }
            : x,
        ),
    );
    setTransitions((prev) => prev.filter((tr) => tr.clipId !== c.id));
    setSelectedId(null);
  }, [pushHistory, selectedId]);

  /* ---------- nested sequences ---------- */

  /** Nest the selected clip of the visible timeline into a new sequence. */
  const nestSelected = useCallback(() => {
    const sel = clipsRef.current.find((x) => x.id === selectedId);
    if (!sel) {
      setNotice("Select a clip on the timeline first, then Nest.");
      return;
    }
    pushHistory();
    const seq = makeSequence(`Sequence ${sequencesRef.current.length + 1}`);
    const inner: Clip = {
      ...sel,
      id: uid("clip"),
      start: 0,
    };
    seq.clips = [inner];
    const dur = sequenceDuration(seq);
    const nest: Clip = {
      ...sel,
      id: uid("clip"),
      name: `${sel.name} (nest)`,
      assetId: null,
      in: 0,
      out: Math.max(0.1, dur),
      nestId: seq.id,
      text: undefined,
    };
    setSequences((prev) => [...prev, seq]);
    setClips((prev) => [...prev.filter((c) => c.id !== sel.id), nest]);
    setSelectedId(nest.id);
    setNotice(`Nested into ${seq.name} — double-click the nest clip to open it.`);
  }, [pushHistory, selectedId]);

  /** Open a nested sequence by id (from panel or nest clip). */
  const openSequence = useCallback(
    (target: string) => {
      if (!sequencesRef.current.some((sq) => sq.id === target)) {
        setErrorMsg("That nested sequence is missing.");
        return;
      }
      if (seqPathRef.current.includes(target)) {
        setErrorMsg("Already inside that sequence (cycle blocked).");
        return;
      }
      pushHistory();
      setSelectedId(null);
      setSeqPath((prev) => [...prev, target]);
      window.setTimeout(() => seek(0), 30);
    },
    [pushHistory, seek],
  );

  /** Open a nested sequence (double-click a nest clip). */
  const openNest = useCallback(
    (clipId: string) => {
      const c = clipsRef.current.find((x) => x.id === clipId);
      if (c?.nestId) openSequence(c.nestId);
    },
    [openSequence],
  );

  /** Jump the breadcrumb path to the given depth (0 = main timeline). */
  const exitToDepth = useCallback(
    (depth: number) => {
      pushHistory();
      setSelectedId(null);
      setSeqPath((prev) => prev.slice(0, depth));
      window.setTimeout(() => seek(0), 30);
    },
    [pushHistory, seek],
  );

  const sequenceName = useCallback(
    (id: string) => sequencesRef.current.find((sq) => sq.id === id)?.name ?? "Sequence",
    [],
  );

  /** Delete a sequence that nothing references. */
  const deleteSequence = useCallback(
    (id: string) => {
      const referenced =
        mainClipsRef.current.some((c) => c.nestId === id) ||
        sequencesRef.current.some((sq) => sq.id !== id && sq.clips.some((c) => c.nestId === id));
      if (referenced) {
        setErrorMsg("That sequence is used by a nest clip — delete the nest clip first.");
        return;
      }
      if (!window.confirm("Delete this sequence? Its clips will be lost.")) return;
      pushHistory();
      setSequences((prev) => prev.filter((sq) => sq.id !== id));
      setSeqPath((prev) => prev.filter((x) => x !== id));
    },
    [pushHistory],
  );

  const renameSequence = useCallback(
    (id: string, name: string) => {
      pushHistory();
      setSequences((prev) => prev.map((sq) => (sq.id === id ? { ...sq, name } : sq)));
    },
    [pushHistory],
  );

  /* ---------- performance mode ---------- */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPreviewScale(perfScale);
    // Resizing clears the canvas — re-render the current frame so a paused
    // monitor doesn't go black at the new scale.
    renderOnce(playheadTimeRef.current);
  }, [perfScale, renderOnce]);

  const nudge = useCallback(
    (dir: 1 | -1, big: boolean) => {
      const c = clipsRef.current.find((x) => x.id === selectedId);
      if (!c || trackVisRef.current[c.track].locked) return;
      const d = dir * (big ? 5 / 30 : 1 / 30);
      const ns = Math.max(0, c.start + d);
      if (overlapsTrack(clipsRef.current, c.track, ns, ns + clipDuration(c), c.id)) return;
      pushHistory();
      setClips((prev) => prev.map((x) => (x.id === c.id ? { ...x, start: ns } : x)));
    },
    [pushHistory, selectedId],
  );

  /* ---------- effects & transitions ---------- */
  const applyEffect = useCallback(
    (clipId: string, type: EffectType) => {
      const c = clipsRef.current.find((x) => x.id === clipId);
      if (!c || c.kind === "audio") return;
      pushHistory();
      updateClip(clipId, (cc) => ({ ...cc, effects: [...cc.effects, makeEffect(type)] }));
    },
    [pushHistory, updateClip],
  );

  const applyEffectToSelected = useCallback(
    (type: EffectType) => {
      if (selectedId) applyEffect(selectedId, type);
    },
    [selectedId, applyEffect],
  );

  const applyTransition = useCallback(
    (clipId: string, type: TransitionType) => {
      const it = itemsRef.current.find((x) => x.clip.id === clipId);
      if (!it) return;
      if (it.clip.kind === "adjustment") {
        setErrorMsg("Transitions don't apply to adjustment layers.");
        return;
      }
      if (!previousAdjacent(itemsRef.current, it)) {
        setErrorMsg("Put this clip right after another clip to add a transition at the cut.");
        return;
      }
      pushHistory();
      setTransitions((prev) => {
        const rest = prev.filter((tr) => tr.clipId !== clipId);
        return [...rest, { id: uid("tr"), clipId, type, duration: 0.5 }];
      });
    },
    [pushHistory],
  );

  const patchTransition = useCallback(
    (patch: Partial<ClipTransition>) => {
      if (!selectedTransition) return;
      const id = selectedTransition.id;
      setTransitions((prev) =>
        prev.map((tr) => (tr.id === id ? { ...tr, ...patch } : tr)),
      );
    },
    [selectedTransition],
  );

  const removeTransition = useCallback(() => {
    if (!selectedTransition) return;
    pushHistory();
    const id = selectedTransition.id;
    setTransitions((prev) => prev.filter((tr) => tr.id !== id));
  }, [pushHistory, selectedTransition]);

  /* ---------- markers ---------- */
  const addMarker = useCallback(() => {
    pushHistory();
    const t = playheadTimeRef.current;
    setMarkers((prev) => [
      ...prev,
      { id: uid("mk"), time: t, label: `Marker ${prev.length + 1}` },
    ]);
  }, [pushHistory]);

  const deleteMarker = useCallback(
    (id: string) => {
      pushHistory();
      setMarkers((prev) => prev.filter((m) => m.id !== id));
    },
    [pushHistory],
  );

  /* ---------- mixer / tracks ---------- */
  const patchBus = useCallback(
    (b: BusId, patch: Partial<BusState>) => {
      setMixer((prev) => ({ ...prev, buses: { ...prev.buses, [b]: { ...prev.buses[b], ...patch } } }));
    },
    [],
  );

  const patchMixer = useCallback((patch: Partial<MixerState>) => {
    setMixer((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleBusMuteSolo = useCallback(
    (b: BusId, key: "muted" | "solo") => {
      pushHistory();
      setMixer((prev) => ({
        ...prev,
        buses: { ...prev.buses, [b]: { ...prev.buses[b], [key]: !prev.buses[b][key] } },
      }));
    },
    [pushHistory],
  );

  const setMaster = useCallback((v: number) => {
    setMixer((prev) => ({ ...prev, master: v }));
  }, []);

  const toggleTrack = useCallback(
    (t: TrackId, key: "locked" | "visible" | "solo") => {
      pushHistory();
      setTrackVis((prev) => ({ ...prev, [t]: { ...prev[t], [key]: !prev[t][key] } }));
    },
    [pushHistory],
  );

  /* ---------- media bin ---------- */
  const addFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setErrorMsg(null);
    setLoadingCount((c) => c + list.length);
    for (const f of list) {
      try {
        const asset = await loadAsset(f);
        setAssets((prev) => [...prev, asset]);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Could not load that file.");
      } finally {
        setLoadingCount((c) => c - 1);
      }
    }
  }, []);

  const addToTimeline = useCallback(
    (asset: Asset) => {
      if (asset.missing || !asset.url) {
        setErrorMsg("That file is offline — relink it first.");
        return;
      }
      pushHistory();
      const track: TrackId = asset.kind === "audio" ? "A1" : "V1";
      const clip = makeClipForAsset(asset, track, 0, uid);
      clip.start = firstFreeSlot(track, playheadTimeRef.current, clipDuration(clip));
      setClips((prev) => [...prev, clip]);
      select(clip.id);
    },
    [pushHistory, firstFreeSlot, select],
  );

  const binDrop = useCallback(
    (assetId: string, track: TrackId, t: number) => {
      const asset = assetsRef.current.find((a) => a.id === assetId);
      if (!asset || asset.missing || !asset.url) return;
      const wantAudio = asset.kind === "audio";
      if (wantAudio && isVideoTrack(track)) {
        setErrorMsg("Audio goes on A1/A2.");
        return;
      }
      if (!wantAudio && !isVideoTrack(track)) {
        setErrorMsg("Video and images go on V1–V3.");
        return;
      }
      pushHistory();
      const clip = makeClipForAsset(asset, track, 0, uid);
      clip.start = firstFreeSlot(track, t, clipDuration(clip));
      setClips((prev) => [...prev, clip]);
      select(clip.id);
    },
    [pushHistory, firstFreeSlot, select],
  );

  /* ---------- source monitor: selection, marks, insert/overwrite ---------- */
  const sourceAsset = assets.find((a) => a.id === sourceAssetId) ?? null;

  const selectAssetForSource = useCallback((id: string | null) => {
    setSourceAssetId(id);
    setSourceIn(null);
    setSourceOut(null);
  }, []);

  // Default the source monitor to the first asset; clear it when it's gone.
  useEffect(() => {
    if (assets.length === 0) {
      if (sourceAssetId) setSourceAssetId(null);
      return;
    }
    if (!sourceAssetId || !assets.some((a) => a.id === sourceAssetId)) {
      setSourceAssetId(assets[0].id);
    }
  }, [assets, sourceAssetId]);

  const markSourceIn = useCallback(
    (t: number) => {
      if (sourceOut != null && t >= sourceOut) {
        setErrorMsg("In point must be before the Out point.");
        return;
      }
      setSourceIn(t);
    },
    [sourceOut],
  );

  const markSourceOut = useCallback(
    (t: number) => {
      if (sourceIn != null && t <= sourceIn) {
        setErrorMsg("Out point must be after the In point.");
        return;
      }
      setSourceOut(t);
    },
    [sourceIn],
  );

  const clearSourceMarks = useCallback(() => {
    setSourceIn(null);
    setSourceOut(null);
  }, []);

  /** I/O keyboard shortcuts: mark in/out at the source monitor's playhead. */
  const setSourceMark = useCallback(
    (which: "in" | "out") => {
      if (!sourceAsset || sourceAsset.missing) {
        setErrorMsg("Select media in the Project panel first.");
        return;
      }
      const t = sourceApiRef.current?.getTime() ?? 0;
      if (which === "in") markSourceIn(t);
      else markSourceOut(t);
    },
    [sourceAsset, markSourceIn, markSourceOut],
  );

  /** Insert the marked source range at the playhead (pushes nothing aside). */
  const insertSourceAtPlayhead = useCallback(
    (asset: Asset, inPt: number | null, outPt: number | null) => {
      if (asset.missing || !asset.url) {
        setErrorMsg("That file is offline — relink it first.");
        return;
      }
      const track = targetTrackForAsset(asset.kind);
      if (trackVisRef.current[track].locked) {
        setErrorMsg(`Track ${track} is locked.`);
        return;
      }
      const range = sourceRangeFor(asset, inPt, outPt);
      pushHistory();
      const clip = makeClipForAsset(asset, track, 0, uid);
      clip.in = range.in;
      clip.out = range.out;
      clip.start = firstFreeSlot(track, playheadTimeRef.current, range.out - range.in);
      setClips((prev) => [...prev, clip]);
      select(clip.id);
      setNotice(`Inserted ${asset.name} at the playhead on ${track}.`);
    },
    [pushHistory, firstFreeSlot, select],
  );

  /**
   * Overwrite the marked source range at the playhead: whatever intersects the
   * range on the target track (V1 for video/images, A1 for audio) is replaced.
   */
  const overwriteSourceAtPlayhead = useCallback(
    (asset: Asset, inPt: number | null, outPt: number | null) => {
      if (asset.missing || !asset.url) {
        setErrorMsg("That file is offline — relink it first.");
        return;
      }
      const track = targetTrackForAsset(asset.kind);
      if (trackVisRef.current[track].locked) {
        setErrorMsg(`Track ${track} is locked.`);
        return;
      }
      const range = sourceRangeFor(asset, inPt, outPt);
      const start = Math.max(0, playheadTimeRef.current);
      const end = start + (range.out - range.in);
      const doomed = new Set(overlappingClipIds(clipsRef.current, [track], start, end));
      pushHistory();
      const clip = makeClipForAsset(asset, track, 0, uid);
      clip.in = range.in;
      clip.out = range.out;
      clip.start = start;
      setClips((prev) => [...prev.filter((c) => !doomed.has(c.id)), clip]);
      setTransitions((prev) => prev.filter((tr) => !doomed.has(tr.clipId)));
      select(clip.id);
      setNotice(
        doomed.size > 0
          ? `Overwrote ${doomed.size} clip${doomed.size === 1 ? "" : "s"} on ${track}.`
          : `Placed ${asset.name} at the playhead on ${track}.`,
      );
    },
    [pushHistory, select],
  );

  /* ---------- clip clipboard (cut / copy / paste) ---------- */
  const copyClip = useCallback(() => {
    const c = clipsRef.current.find((x) => x.id === selectedId);
    if (!c) return;
    setClipboard(JSON.parse(JSON.stringify(c)) as Clip);
    setNotice("Clip copied — Ctrl+V pastes it at the playhead.");
  }, [selectedId]);

  const cutClip = useCallback(() => {
    const c = clipsRef.current.find((x) => x.id === selectedId);
    if (!c) return;
    setClipboard(JSON.parse(JSON.stringify(c)) as Clip);
    deleteClip(c.id);
  }, [selectedId, deleteClip]);

  const pasteClip = useCallback(() => {
    if (!clipboard) return;
    if (trackVisRef.current[clipboard.track].locked) {
      setErrorMsg(`Track ${clipboard.track} is locked.`);
      return;
    }
    pushHistory();
    const nc: Clip = { ...(JSON.parse(JSON.stringify(clipboard)) as Clip), id: uid("clip") };
    nc.start = firstFreeSlot(nc.track, playheadTimeRef.current, clipDuration(nc));
    setClips((prev) => [...prev, nc]);
    select(nc.id);
  }, [clipboard, pushHistory, firstFreeSlot, select]);

  const setClipSpeed = useCallback(
    (clipId: string, speed: number) => {
      editClip(clipId, (c) => ({ ...c, speed: clampClipSpeed(speed) }));
    },
    [editClip],
  );

  const renameAsset = useCallback(
    (id: string, name: string) => {
      pushHistory();
      setAssets((prev) => prev.map((a) => (a.id === id ? { ...a, name } : a)));
    },
    [pushHistory],
  );

  const newTextClip = useCallback(() => {
    pushHistory();
    const clip = makeTextClip("V2", 0, uid);
    clip.start = firstFreeSlot("V2", playheadTimeRef.current, clipDuration(clip));
    setClips((prev) => [...prev, clip]);
    select(clip.id);
  }, [pushHistory, firstFreeSlot, select]);

  /** Titles tab: drop a preset animated title at the playhead. */
  const applyTitlePreset = useCallback(
    (presetId: string) => {
      try {
        pushHistory();
        const clip = titlePresetClip(presetId, 0, uid);
        clip.start = firstFreeSlot(
          clip.track,
          playheadTimeRef.current,
          clipDuration(clip),
        );
        setClips((prev) => [...prev, clip]);
        select(clip.id);
        setNotice(
          `"${clip.name}" added at the playhead — edit its text in Effect Controls.`,
        );
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : String(e));
      }
    },
    [pushHistory, firstFreeSlot, select],
  );

  /** Titles tab: 5s animated title card at the very start of the timeline. */
  const addIntro = useCallback(() => {
    pushHistory();
    const clip = makeIntroClip(uid);
    const overlapped = overlapsTrack(clipsRef.current, clip.track, 0, 5);
    setClips((prev) => [...prev, clip]);
    select(clip.id);
    setNotice(
      overlapped
        ? "Intro title card added at the start — it overlaps existing clips on V3."
        : "Intro title card added at the start of the timeline.",
    );
  }, [pushHistory, select]);

  /**
   * Voiceover panel: commit a captured TTS recording as a genuine audio
   * clip — it previews, mixes and exports like any recorded audio.
   */
  const commitVoiceover = useCallback(
    (asset: Asset, atTime: number, track: TrackId) => {
      pushHistory();
      setAssets((prev) => [...prev, asset]);
      const clip = makeClipForAsset(asset, track, 0, uid);
      clip.name = "Voiceover";
      clip.duckRole = "dialogue";
      clip.start = firstFreeSlot(track, atTime, clipDuration(clip));
      setClips((prev) => [...prev, clip]);
      select(clip.id);
    },
    [pushHistory, firstFreeSlot, select],
  );

  /** Voiceover fallback: add a preview-only scheduled TTS cue. */
  const addVoCue = useCallback((start: number, s: VoiceoverSettings) => {
    const clean = sanitizeVoiceoverSettings(s);
    if (!clean.text) return;
    setVoCues((prev) => [...prev, makeVoiceoverCue(uid("cue"), start, clean)]);
  }, []);

  const removeVoCue = useCallback((id: string) => {
    setVoCues((prev) => prev.filter((c) => c.id !== id));
  }, []);

  /** Adjustment layer: a full-frame effects sleeve over the top video track. */
  const newAdjustmentLayer = useCallback(() => {
    pushHistory();
    const layer = makeAdjustmentClip("V3", 0, uid);
    layer.start = firstFreeSlot("V3", playheadTimeRef.current, clipDuration(layer));
    setClips((prev) => [...prev, layer]);
    select(layer.id);
    setNotice("Adjustment layer added on V3 — add effects in Effect Controls.");
  }, [pushHistory, firstFreeSlot, select]);

  /** Apply a cinematic Look to the selected clip (replaces its effects). */
  const applyLookToClip = useCallback(
    (look: LookDef) => {
      if (!selectedId) return;
      pushHistory();
      const effects = makeLookEffects(look);
      setClips((prev) =>
        prev.map((c) => (c.id === selectedId ? { ...c, effects } : c)),
      );
      setNotice(`Look "${look.name}" applied.`);
    },
    [selectedId, pushHistory],
  );

  /** Apply a cinematic Look via a new adjustment layer at the playhead. */
  const applyLookAsAdjustment = useCallback(
    (look: LookDef) => {
      pushHistory();
      const layer = makeAdjustmentClip("V3", 0, uid);
      layer.effects = makeLookEffects(look);
      layer.start = firstFreeSlot("V3", playheadTimeRef.current, clipDuration(layer));
      setClips((prev) => [...prev, layer]);
      select(layer.id);
      setNotice(`Look "${look.name}" added as an adjustment layer.`);
    },
    [pushHistory, firstFreeSlot, select],
  );

  const patchOverlay = useCallback(
    (id: string, patch: Partial<TextOverlay>) => {
      pushHistory();
      setCaptions((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
    },
    [pushHistory],
  );

  const importCaptions = useCallback(
    (list: TextOverlay[]) => {
      pushHistory();
      setCaptions((prev) => [...prev, ...list]);
      setNotice(`${list.length} caption${list.length === 1 ? "" : "s"} added from transcription.`);
    },
    [pushHistory],
  );

  const transcribeControls: TranscribeControls = useMemo(
    () => ({
      onPlayFromStart: () => {
        seek(0);
        setPlaying(true);
      },
      onStop: () => setPlaying(false),
      getTime: () => playheadTimeRef.current,
      getTotal: () => totalRef.current,
    }),
    [seek],
  );

  const removeAsset = useCallback(
    (id: string) => {
      pushHistory();
      setAssets((prev) => {
        const asset = prev.find((a) => a.id === id);
        if (asset) revokeAsset(asset);
        return prev.filter((a) => a.id !== id);
      });
      setClips((prev) => prev.filter((c) => c.assetId !== id));
    },
    [pushHistory],
  );

  const relink = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    setErrorMsg(null);
    let linked = 0;
    for (const f of files) {
      const target = assetsRef.current.find((a) => a.missing && a.name === f.name);
      if (!target) continue;
      try {
        const fresh = await loadAsset(f);
        setAssets((prev) =>
          prev.map((a) =>
            a.id === target.id
              ? { ...fresh, id: target.id, missing: false }
              : a,
          ),
        );
        linked += 1;
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : `Could not relink "${f.name}".`);
      }
    }
    if (linked === 0) setErrorMsg("No files matched the offline media (names must match).");
    else setNotice(`Relinked ${linked} file${linked === 1 ? "" : "s"}.`);
  }, []);

  /* ---------- captions ---------- */
  const addOverlay = useCallback(
    (o: TextOverlay) => {
      pushHistory();
      setCaptions((prev) => [...prev, o]);
    },
    [pushHistory],
  );
  const deleteOverlay = useCallback(
    (id: string) => {
      pushHistory();
      setCaptions((prev) => prev.filter((o) => o.id !== id));
    },
    [pushHistory],
  );

  /* ---------- text-based editing (transcript panel) ---------- */
  const deleteTranscriptRanges = useCallback(
    (ranges: [number, number][]) => {
      if (ranges.length === 0) return;
      pushHistory();
      const next = rangesToRippleDelete(clipsRef.current, ranges);
      const ids = new Set(next.map((c) => c.id));
      setClips(next);
      setTransitions((tprev) => tprev.filter((tr) => ids.has(tr.clipId)));
      setCaptions((prev) => deleteRangesFromCaptions(prev, ranges));
      setSelectedId(null);
    },
    [pushHistory],
  );

  /** Build a seekable offscreen video element for a clip's asset. */
  const assetVideoFor = useCallback(async (clipId: string): Promise<HTMLVideoElement | null> => {
    const c = clipsRef.current.find((x) => x.id === clipId);
    const asset = c?.assetId ? assetsRef.current.find((a) => a.id === c.assetId) : null;
    if (!c || c.kind !== "video" || !asset || !asset.url) return null;
    const video = document.createElement("video");
    video.muted = true;
    (video as HTMLVideoElement & { preload: string }).preload = "auto";
    video.src = asset.url;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("load"));
    });
    return video;
  }, []);

  /** Auto reframe: motion-following pan keyframes for a 9:16 or 1:1 center crop. */
  const runAutoReframe = useCallback(
    async (clipId: string, target: "9:16" | "1:1") => {
      const video = await assetVideoFor(clipId).catch(() => null);
      if (!video) {
        setErrorMsg("Auto reframe needs a linked video clip.");
        return;
      }
      setNotice("Analyzing motion for auto reframe…");
      try {
        const a = await analyzeReframe(video, target);
        pushHistory();
        updateClip(clipId, (cc) => ({
          ...cc,
          kfs: { ...cc.kfs, x: mapKfsToClipLocal(a.kfs, cc) },
        }));
        setNotice(`Auto reframe applied (${target}) — pan keyframes added to Position X.`);
      } catch {
        setErrorMsg("Auto reframe failed on this clip.");
      } finally {
        video.src = "";
        video.remove();
      }
    },
    [assetVideoFor, pushHistory, updateClip],
  );

  /** Stabilizer (Beta): translation + mild roll smoothing via block matching. */
  const runStabilize = useCallback(
    async (clipId: string) => {
      const video = await assetVideoFor(clipId).catch(() => null);
      if (!video) {
        setErrorMsg("Stabilizer needs a linked video clip.");
        return;
      }
      setNotice("Stabilizing (Beta)… this can take a while on long clips.");
      try {
        const s = await estimateStabilization(video);
        pushHistory();
        updateClip(clipId, (cc) => ({
          ...cc,
          scale: Math.max(cc.scale, 110), // hide counter-move edges
          kfs: {
            ...cc.kfs,
            x: mapKfsToClipLocal(s.dx, cc),
            y: mapKfsToClipLocal(s.dy, cc),
            rotation: mapKfsToClipLocal(s.rot, cc),
          },
        }));
        setNotice("Stabilizer (Beta) applied — review the result before export.");
      } catch {
        setErrorMsg("Stabilizer failed on this clip.");
      } finally {
        video.src = "";
        video.remove();
      }
    },
    [assetVideoFor, pushHistory, updateClip],
  );

  /* ---------- transport ---------- */
  /** J/K/L shuttle: K pauses; L steps +1 → +2 → +4 → +8; J steps −1 → −2 → −4 → −8. */
  const shuttle = useCallback(
    (dir: "j" | "k" | "l") => {
      const ns = nextShuttleSpeed(speedRef.current, dir);
      if (ns === 0) {
        speedRef.current = 0;
        setShuttleSpeed(0);
        setPlaying(false);
        return;
      }
      if (itemsRef.current.length === 0) {
        setErrorMsg("Add a clip to the timeline first.");
        return;
      }
      if (ns > 0) {
        engineRef.current?.ensureAudio();
        if (playheadTimeRef.current >= totalRef.current - 0.01) seek(0);
      } else if (playheadTimeRef.current <= 0.01) {
        return; // nothing behind the playhead to reverse through
      }
      speedRef.current = ns;
      setShuttleSpeed(ns);
      setPlaying(true);
    },
    [seek],
  );

  const togglePlay = useCallback(() => {
    if (playing) {
      speedRef.current = 0;
      setShuttleSpeed(0);
      setPlaying(false);
      return;
    }
    if (itemsRef.current.length === 0) {
      setErrorMsg("Add a clip to the timeline first.");
      return;
    }
    engineRef.current?.ensureAudio();
    speedRef.current = 1;
    setShuttleSpeed(1);
    if (playheadTimeRef.current >= totalRef.current - 0.01) seek(0);
    setPlaying(true);
  }, [playing, seek]);

  const stop = useCallback(() => {
    speedRef.current = 0;
    setShuttleSpeed(0);
    setPlaying(false);
    seek(0);
  }, [seek]);

  const gotoEditPoint = useCallback(
    (dir: -1 | 1) => {
      const t = playheadTimeRef.current;
      const pts: number[] = [];
      for (const it of itemsRef.current) {
        pts.push(it.start, it.end);
      }
      const eps = 0.02;
      const target =
        dir < 0
          ? Math.max(...pts.filter((p) => p < t - eps), -1)
          : Math.min(...pts.filter((p) => p > t + eps), Infinity);
      if (target >= 0 && isFinite(target)) seek(target);
    },
    [seek],
  );

  /* ---------- export ---------- */
  const finishExport = useCallback(() => {
    exportRef.current = false;
    setPlaying(false);
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    }
  }, []);
  finishExportRef.current = finishExport;

  const quickWebmExport = useCallback(() => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine || !canvas || exporting) return;
    if (itemsRef.current.length === 0) {
      setErrorMsg("Add a clip to the timeline first.");
      return;
    }
    if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      setErrorMsg("Export isn't supported in this browser. Try Chrome or Edge on desktop.");
      return;
    }
    const actx = engine.ensureAudio();
    let stream: MediaStream;
    try {
      stream = canvas.captureStream(30);
    } catch {
      setErrorMsg("Could not capture the preview. Try Chrome or Edge on desktop.");
      return;
    }
    if (actx) {
      const dest = engine.connectExportDest();
      if (dest) {
        for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
      }
    }
    const candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mime =
      candidates.find((c) => {
        try {
          return MediaRecorder.isTypeSupported(c);
        } catch {
          return false;
        }
      }) ?? "";
    let rec: MediaRecorder;
    try {
      rec = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 14_000_000 })
        : new MediaRecorder(stream);
    } catch {
      setErrorMsg("Export isn't supported in this browser. Try Chrome or Edge on desktop.");
      return;
    }
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      // Re-enable the preview watermark — it was off during capture so it
      // doesn't bake into the WebM file.
      engine.setWatermarkPreview(true);
      const type = rec.mimeType || "video/webm";
      const blob = new Blob(chunks, { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safe = projectName.replace(/[^\w\- ]+/g, "").trim() || "clipmint-export";
      a.download = `${safe}.webm`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      engine.disconnectExportDest();
      for (const tr of stream.getTracks()) tr.stop();
      setExporting(false);
      setExportProgress(0);
    };
    recorderRef.current = rec;
    // The watermark is a preview-only anti-rip deterrent — keep it out of the
    // captured WebM (captureStream records the live preview canvas).
    engine.setWatermarkPreview(false);
    rec.start(500);
    exportRef.current = true;
    setExporting(true);
    setExportProgress(0);
    seek(0);
    setPlaying(true);
  }, [exporting, seek, projectName]);

  /* ---- MP4 render queue (offline WebCodecs) ---- */
  const jobsRef = useRef<ExportJob[]>([]);
  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  const addJob = useCallback((cfg: ExportJobConfig) => {
    setJobs((prev) => [...prev, { ...cfg, id: uid("job"), status: "queued", progress: 0 }]);
  }, []);

  const removeJob = useCallback((id: string) => {
    setJobs((prev) => {
      const j = prev.find((x) => x.id === id);
      if (j?.url) {
        try {
          URL.revokeObjectURL(j.url);
        } catch {
          /* ignore */
        }
      }
      return prev.filter((x) => x.id !== id);
    });
  }, []);

  const renderQueue = useCallback(async () => {
    const queued = jobsRef.current.filter((j) => j.status === "queued");
    if (queued.length === 0) return;
    if (queueAbortRef.current) return; // already running
    setQueueRunning(true);
    setPlaying(false);
    const abort = new AbortController();
    queueAbortRef.current = abort;
    try {
      for (const job of queued) {
        if (abort.signal.aborted) break;
        setJobs((prev) =>
          prev.map((j) => (j.id === job.id ? { ...j, status: "rendering", progress: 0 } : j)),
        );
        const q = MP4_QUALITIES.find((x) => x.id === job.quality) ?? MP4_QUALITIES[1];
        try {
          const inputs = {
            clips: mainClipsRef.current,
            sequences: sequencesRef.current,
            assets: assetsRef.current,
            captions: captionsRef.current,
            transitions: transitionsRef.current,
            trackVis: trackVisRef.current,
            mixer: mixerRef.current,
          };
          const onProgress = (p: number) =>
            setJobs((prev) =>
              prev.map((j) => (j.id === job.id ? { ...j, progress: p } : j)),
            );
          let blob: Blob;
          let gifBytes: number | undefined;
          if (job.format === "gif") {
            // Animated GIF: same offline frame path as MP4 (watermark-free),
            // palette-encoded with gifenc. Routed through the reward gate.
            blob = await renderGIF(inputs, {
              width: job.width,
              height: job.height,
              fps: job.fps,
              start: job.gifStart ?? 0,
              end: job.gifEnd ?? totalDuration(mainClipsRef.current),
              onProgress,
              signal: abort.signal,
            });
            gifBytes = blob.size;
          } else if (job.format === "wav") {
            blob = await renderWAV(inputs, {
              onProgress,
              signal: abort.signal,
              normalizeLoudness: job.normalizeLoudness ?? false,
            });
          } else {
            blob = await renderMP4(inputs, {
              width: job.width,
              height: job.height,
              fps: job.fps,
              videoBitrate: q.video,
              audioBitrate: q.audio,
              normalizeLoudness: job.normalizeLoudness ?? false,
              onProgress,
              signal: abort.signal,
            });
          }
          const url = URL.createObjectURL(blob);
          setJobs((prev) =>
            prev.map((j) =>
              j.id === job.id
                ? { ...j, status: "done", progress: 1, url, gifBytes }
                : j,
            ),
          );
          // Route the download through the reward gate: watch 2 short ads to
          // unlock. The gate's onUnlock fires the actual download; closing the
          // gate leaves the finished job in the queue (ExportDialog also has a
          // manual download link, so this is never a dead end).
          setGatedJob({
            jobId: job.id,
            url,
            name: job.name.replace(/[^\w\- ]+/g, "").trim() || "clipmint",
            ext: job.format === "gif" ? "gif" : job.format === "wav" ? "wav" : "mp4",
          });
        } catch (e) {
          if (abort.signal.aborted) {
            setJobs((prev) =>
              prev.map((j) =>
                j.id === job.id
                  ? { ...j, status: "queued", progress: 0, error: "Cancelled." }
                  : j,
              ),
            );
            break;
          }
          const msg = e instanceof Error ? e.message : String(e);
          setJobs((prev) =>
            prev.map((j) => (j.id === job.id ? { ...j, status: "error", error: msg } : j)),
          );
        }
      }
    } finally {
      setQueueRunning(false);
      queueAbortRef.current = null;
    }
  }, []);

  const cancelQueue = useCallback(() => {
    queueAbortRef.current?.abort();
  }, []);

  /* ---------- re-render paused frame, clamp playhead ---------- */
  useEffect(() => {
    if (!playing) renderOnce(playheadTimeRef.current);
  }, [items, captions, transitions, trackVis, mixer, canvasSize, playing, renderOnce]);

  /* Preview-only voiceover cues: each play session gets a fresh "fired" set;
     pausing cancels any in-flight speech so cues can't leak into silence. */
  useEffect(() => {
    if (playing) {
      voPlaySessionRef.current += 1;
      voFiredRef.current.clear();
    } else {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }, [playing]);

  useEffect(() => {
    if (!playing || voCues.length === 0) return;
    let voices: { voiceURI: string; name: string; lang: string }[] = [];
    try {
      voices = window.speechSynthesis
        .getVoices()
        .map((v) => ({ voiceURI: v.voiceURI, name: v.name, lang: v.lang }));
    } catch {
      /* ignore */
    }
    for (const cue of voCues) {
      const key = `${voPlaySessionRef.current}:${cue.id}`;
      if (voFiredRef.current.has(key)) continue;
      if (cueShouldFire(cue, uiTime, true, false)) {
        voFiredRef.current.add(key);
        void speakVoiceover(cue.settings, voices).catch(() => {
          /* a failed cue must never break playback */
        });
      }
    }
  }, [uiTime, playing, voCues]);

  useEffect(() => {
    positionPlayhead(playheadTimeRef.current);
  }, [pxPerSec, positionPlayhead]);

  useEffect(() => {
    if (playheadTimeRef.current > total) seek(total);
    if (selectedId && !clips.some((c) => c.id === selectedId)) setSelectedId(null);
  }, [total, clips, selectedId, seek]);

  useEffect(() => {
    if (!errorMsg) return;
    const t = window.setTimeout(() => setErrorMsg(null), 7000);
    return () => window.clearTimeout(t);
  }, [errorMsg]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(t);
  }, [notice]);

  /* ---------- keyboard shortcuts ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      const k = e.key;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "k") {
        e.preventDefault();
        razorAll();
      } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "s") {
        e.preventDefault();
        downloadProject(
          {
            name: projectName, canvas: canvasSize, clips: mainClipsRef.current,
            sequences: sequencesRef.current,
            transitions: transitionsRef.current, markers: markersRef.current,
            captions: captionsRef.current, mixer: mixerRef.current,
            trackVis: trackVisRef.current, assets: assetsRef.current,
          },
          assetsRef.current,
        );
        setNotice("Project saved to file.");
      } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "x") {
        e.preventDefault();
        cutClip();
      } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "c") {
        e.preventDefault();
        copyClip();
      } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "v") {
        e.preventDefault();
        pasteClip();
      } else if (k === "v" || k === "V") setTool("select");
      else if (k === "c" || k === "C") setTool((t) => (t === "razor" ? "select" : "razor"));
      else if (k === "s" || k === "S") setSnapOn((v) => !v);
      else if (k === "m" || k === "M") addMarker();
      else if (k === "t" || k === "T") newTextClip();
      else if (k === "e" || k === "E") setShowExport(true);
      else if (k === "j" || k === "J") shuttle("j");
      else if (k === "k" || k === "K") shuttle("k");
      else if (k === "l" || k === "L") shuttle("l");
      else if (k === "i" || k === "I") setSourceMark("in");
      else if (k === "o" || k === "O") setSourceMark("out");
      else if (k === "?" ) setShowHelp(true);
      else if (k === "Delete" || k === "Backspace") {
        e.preventDefault();
        if (e.shiftKey) rippleDelete();
        else deleteClip();
      } else if (k === "ArrowLeft" || k === "ArrowRight") {
        e.preventDefault();
        const dir = k === "ArrowLeft" ? -1 : 1;
        if (selectedId) nudge(dir, e.shiftKey);
        else seek(playheadTimeRef.current + dir * (e.shiftKey ? 1 : 1 / 30));
      } else if (k === "ArrowUp") {
        e.preventDefault();
        gotoEditPoint(-1);
      } else if (k === "ArrowDown") {
        e.preventDefault();
        gotoEditPoint(1);
      } else if (k === "Home") {
        e.preventDefault();
        seek(0);
      } else if (k === "End") {
        e.preventDefault();
        seek(totalRef.current);
      } else if (k === "+" || k === "=") {
        setPxPerSec((v) => Math.min(400, Math.round(v * 1.25)));
      } else if (k === "-" || k === "_") {
        setPxPerSec((v) => Math.max(8, Math.round(v / 1.25)));
      } else if (k === "Escape") {
        setShowHelp(false);
        setTool("select");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    togglePlay, razorAll, undo, redo, deleteClip, rippleDelete, nudge,
    seek, gotoEditPoint, addMarker, newTextClip, selectedId,
    projectName, canvasSize, shuttle, setSourceMark, cutClip, copyClip, pasteClip,
  ]);

  const changeCanvasSize = (key: CanvasSizeKey) => {
    setCanvasSize(key);
    const cs0 = CANVAS_SIZES[key];
    engineRef.current?.setFullSize(cs0.w, cs0.h);
  };

  const fitZoom = () => {
    if (total <= 0) return;
    const avail = Math.max(300, window.innerWidth - 200);
    setPxPerSec(Math.max(8, Math.min(400, Math.floor(avail / total))));
  };

  const getLevel = useCallback(() => engineRef.current?.getLevel() ?? 0, []);

  /** Drag handle between the left panel and the monitors (vertical divider). */
  const startResizeLeft = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftPanelW;
    const move = (ev: PointerEvent) =>
      setLeftPanelW(Math.min(560, Math.max(200, startW + ev.clientX - startX)));
    const up = () => window.removeEventListener("pointermove", move);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  /** Drag handle between the monitors and the timeline (horizontal divider). */
  const startResizeTimeline = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = timelineH;
    const move = (ev: PointerEvent) =>
      setTimelineH(Math.min(620, Math.max(180, startH - (ev.clientY - startY))));
    const up = () => window.removeEventListener("pointermove", move);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const toolBtn = (id: Tool, label: string, hint: string) => (
    <button
      type="button"
      onClick={() => setTool(id)}
      title={hint}
      aria-pressed={tool === id}
      className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
        tool === id ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#131316] text-zinc-200">
      {/* top bar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-800 bg-[#1b1b1e] px-3">
        <Link href="/" className="text-xs font-medium text-zinc-400 hover:text-white" title="Back to ClipMint home">
          ←
        </Link>
        <span className="text-sm font-bold tracking-tight text-white">
          ClipMint <span className="font-medium text-zinc-500">Studio</span>
        </span>
        <input
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          className="ml-2 w-40 rounded-md border border-transparent bg-transparent px-2 py-1 text-xs text-zinc-300 outline-none hover:border-zinc-700 focus:border-blue-600 sm:w-56"
          aria-label="Project name"
        />
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={newProject} title="New project" className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-700">New</button>
          <button
            type="button"
            onClick={() =>
              downloadProject(
                {
                  name: projectName, canvas: canvasSize, clips: mainClipsRef.current,
                  sequences: sequencesRef.current,
                  transitions: transitionsRef.current, markers: markersRef.current,
                  captions: captionsRef.current, mixer: mixerRef.current,
                  trackVis: trackVisRef.current, assets: assetsRef.current,
                },
                assetsRef.current,
              )
            }
            title="Save project to file (Ctrl+S)"
            className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-700"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => projectFileRef.current?.click()}
            title="Open project file"
            className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-700"
          >
            Open
          </button>
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800 text-sm font-bold text-zinc-300 hover:bg-zinc-700"
          >
            ?
          </button>
          <label className="hidden items-center gap-1.5 text-xs text-zinc-400 sm:flex">
            Canvas
            <select
              value={canvasSize}
              onChange={(e) => changeCanvasSize(e.target.value as CanvasSizeKey)}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-none focus:border-blue-500"
              aria-label="Canvas resolution"
            >
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => setShowExport(true)}
            disabled={queueRunning || clips.length === 0}
            title="Export (E)"
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
          >
            Export
          </button>
        </div>
      </header>

      {exporting && (
        <div className="shrink-0 border-b border-zinc-800 bg-zinc-900 px-4 py-2">
          <div className="flex items-center gap-3 text-xs text-zinc-300">
            <span className="font-semibold">Rendering in real time…</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full rounded-full bg-blue-500 transition-[width]" style={{ width: `${Math.round(exportProgress * 100)}%` }} />
            </div>
            <span className="tabular-nums">{Math.round(exportProgress * 100)}%</span>
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            A {Math.max(1, Math.round(total))}s video takes about {Math.max(1, Math.round(total))}s to render. Keep this tab focused for the smoothest result.
          </p>
        </div>
      )}

      {notice && (
        <div className="shrink-0 border-b border-blue-900 bg-blue-950/60 px-4 py-1.5 text-xs text-blue-200">
          {notice}
        </div>
      )}

      {/* main: left panel + monitors */}
      <div className="flex min-h-0 flex-1">
        {leftCollapsed ? (
          <div className="flex w-10 shrink-0 flex-col items-center border-r border-zinc-800 bg-[#1b1b1e] py-2">
            <button
              type="button"
              onClick={() => setLeftCollapsed(false)}
              title="Expand side panel"
              aria-label="Expand side panel"
              className="rounded-lg bg-zinc-800 px-2 py-1.5 text-xs font-bold text-zinc-300 transition hover:bg-zinc-700"
            >
              »
            </button>
          </div>
        ) : (
        <aside style={{ width: leftPanelW }} className="flex shrink-0 flex-col border-r border-zinc-800 bg-[#1b1b1e] p-2">
          <div className="mb-2 flex flex-wrap items-center gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setLeftTab(t.id)}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                  leftTab === t.id ? "bg-zinc-700 text-white" : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {t.label}
                {t.id === "captions" && captions.length > 0 && (
                  <span className="ml-1 rounded-full bg-blue-600 px-1.5 text-[10px] text-white">{captions.length}</span>
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setLeftCollapsed(true)}
              title="Collapse side panel"
              aria-label="Collapse side panel"
              className="ml-auto rounded-lg px-2 py-1.5 text-[11px] font-bold text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
            >
              «
            </button>
          </div>
          <div className="min-h-0 flex-1">
            {leftTab === "project" && (
              <BinPanel
                assets={assets}
                loadingCount={loadingCount}
                selectedAssetId={sourceAssetId}
                onSelectAsset={selectAssetForSource}
                onAddFiles={(f) => void addFiles(f)}
                onAddToTimeline={addToTimeline}
                onRemoveAsset={removeAsset}
                onRenameAsset={renameAsset}
                onRelink={(f) => void relink(f)}
                onNewText={newTextClip}
                onNewAdjustment={newAdjustmentLayer}
              />
            )}
            {leftTab === "control" && (
              <EffectControls
                clip={selectedClip}
                playhead={uiTime}
                onSeek={seek}
                onUpdateClip={updateClip}
                onEditClip={editClip}
                onBeginEdit={pushHistory}
                onDeleteClip={() => deleteClip()}
                transition={selectedTransition}
                onPatchTransition={patchTransition}
                onRemoveTransition={removeTransition}
              />
            )}
            {leftTab === "effects" && (
              <LibraryPanel
                selectedClip={selectedClip}
                onApplyEffect={applyEffectToSelected}
                onApplyTransition={(type) => selectedId && applyTransition(selectedId, type)}
              />
            )}
            {leftTab === "looks" && (
              <LooksPanel
                hasSelection={!!selectedClip}
                onApplyToClip={applyLookToClip}
                onApplyAsAdjustment={applyLookAsAdjustment}
              />
            )}
            {leftTab === "scopes" && (
              <ScopesPanel
                getCanvas={() => canvasRef.current}
                active={leftTab === "scopes"}
              />
            )}
            {leftTab === "audio" && (
              <MixerPanel
                mixer={mixer}
                onPatchBus={(b, p) => patchBus(b, p)}
                onPatchMixer={patchMixer}
                onMaster={setMaster}
                getLevel={getLevel}
                onBeginEdit={pushHistory}
              />
            )}
            {leftTab === "sequences" && (
              <SequencesPanel
                sequences={sequences}
                activeSeqId={activeSeqId}
                hasSelection={!!selectedClip}
                onNest={nestSelected}
                onOpen={openSequence}
                onDelete={deleteSequence}
                onRename={renameSequence}
              />
            )}
            {leftTab === "titles" && (
              <TitlesPanel
                onApplyPreset={applyTitlePreset}
                onAddIntro={addIntro}
              />
            )}
            {leftTab === "voiceover" && (
              <VoiceoverPanel
                getPlayheadTime={() => playheadTimeRef.current}
                onCommitVoiceover={commitVoiceover}
                cues={voCues}
                onAddCue={addVoCue}
                onRemoveCue={removeVoCue}
                onNotice={setNotice}
              />
            )}
            {leftTab === "captions" && (
              <CaptionsPanel
                overlays={captions}
                total={total}
                playhead={playheadTimeRef.current}
                projectName={projectName}
                onAddOverlay={addOverlay}
                onDeleteOverlay={deleteOverlay}
                onPatchOverlay={patchOverlay}
                onImportCaptions={importCaptions}
                transcribe={transcribeControls}
              />
            )}
            {leftTab === "transcript" && (
              <TranscriptPanel
                captions={captions}
                currentTime={uiTime}
                onSeek={seek}
                onDeleteRanges={deleteTranscriptRanges}
              />
            )}
          </div>
          {/* Dedicated labeled ad rail — normal flow at the panel bottom, never over canvas/timeline. */}
          <div className="shrink-0 border-t border-zinc-800 pt-2">
            <SponsoredSection slot="clipmint-editor-rail" compact />
          </div>
        </aside>
        )}
        {!leftCollapsed && (
          <div
            onPointerDown={startResizeLeft}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize side panel"
            title="Drag to resize"
            className="w-1.5 shrink-0 cursor-col-resize bg-[#141416] transition hover:bg-blue-600"
          />
        )}

        {/* monitors: source (left) + program (right) */}
        <div className="flex min-h-0 min-w-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-zinc-800">
            <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800 bg-[#1b1b1e] px-3 py-1.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Source</h2>
              <span className="truncate text-[11px] text-zinc-500" title={sourceAsset?.name ?? ""}>
                {sourceAsset ? sourceAsset.name : "No media selected"}
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <SourceMonitor
                asset={sourceAsset}
                sourceIn={sourceIn}
                sourceOut={sourceOut}
                onSetIn={markSourceIn}
                onSetOut={markSourceOut}
                onClearMarks={clearSourceMarks}
                onInsert={insertSourceAtPlayhead}
                onOverwrite={overwriteSourceAtPlayhead}
                apiRef={sourceApiRef}
              />
            </div>
          </div>

          {/* program monitor */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800 bg-[#1b1b1e] px-3 py-1.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Program</h2>
              {shuttleSpeed !== 0 && shuttleSpeed !== 1 && (
                <span
                  className="rounded bg-amber-600/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300"
                  title="Shuttle speed — press K to stop"
                >
                  {shuttleLabel(shuttleSpeed)}
                </span>
              )}
            </div>
          <div className="relative min-h-0 flex-1 bg-black">
            <canvas
              ref={canvasRef}
              className="absolute inset-0 h-full w-full object-contain"
            />
            {assets.length === 0 && clips.length === 0 && (
              <button
                type="button"
                onClick={() => setLeftTab("project")}
                className="absolute inset-3 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-700 bg-zinc-950/70 text-center transition hover:border-blue-500"
              >
                <span className="text-sm font-semibold text-zinc-200">Import media to start editing</span>
                <span className="max-w-xs text-[11px] leading-relaxed text-zinc-500">
                  Video, audio and images work. Everything runs in your browser — nothing is uploaded.
                </span>
              </button>
            )}
          </div>
          {/* transport */}
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-zinc-800 bg-[#1b1b1e] px-3 py-2">
            <button type="button" onClick={togglePlay} className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white transition hover:bg-blue-500" aria-label={playing ? "Pause (Space)" : "Play (Space)"} title="Play / pause (Space)">
              {playing ? <IconPause /> : <IconPlay />}
            </button>
            <button type="button" onClick={stop} className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-800 text-zinc-200 transition hover:bg-zinc-700" aria-label="Stop" title="Stop">
              <IconStop />
            </button>
            <span className="ml-2 font-mono text-sm tabular-nums text-zinc-100">
              {formatTimecode(uiTime)}
            </span>
            <span className="font-mono text-xs tabular-nums text-zinc-500">/ {formatTimecode(total)}</span>
            <span className="mx-1 hidden text-zinc-700 sm:inline">|</span>
            <div
              className="flex items-center gap-0.5 rounded-lg bg-zinc-800 p-0.5"
              title="Preview resolution — exports always render at full resolution"
              role="group"
              aria-label="Preview resolution"
            >
              <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-zinc-500">Preview</span>
              {([["Full", 1], ["1/2", 0.5], ["1/4", 0.25]] as const).map(([label, v]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setPerfScale(v)}
                  aria-pressed={perfScale === v}
                  className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${perfScale === v ? "bg-blue-600 text-white" : "text-zinc-400 hover:text-zinc-200"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="mx-1 hidden text-zinc-700 sm:inline">|</span>
            {toolBtn("select", "Select", "Selection tool (V)")}
            {toolBtn("razor", "Razor", "Razor tool — click a clip to split (C)")}
            <button
              type="button"
              onClick={() => setSnapOn((v) => !v)}
              title="Snapping (S)"
              aria-pressed={snapOn}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${snapOn ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"}`}
            >
              Snap
            </button>
            <button type="button" onClick={addMarker} title="Add marker (M)" className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700">Marker</button>
            <button type="button" onClick={razorAll} disabled={clips.length === 0} title="Split all unlocked tracks at playhead (Ctrl+K)" className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 disabled:opacity-40">Split</button>
            <button type="button" onClick={() => deleteClip()} disabled={!selectedId} title="Lift — delete selected, leave gap (Del)" className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 disabled:opacity-40">Lift</button>
            <button type="button" onClick={rippleDelete} disabled={!selectedId} title="Ripple delete — close the gap (Shift+Del)" className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 disabled:opacity-40">Ripple Del</button>
            <span className="mx-1 hidden text-zinc-700 sm:inline">|</span>
            <button type="button" onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo" className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-bold text-zinc-200 hover:bg-zinc-700">↩</button>
            <button type="button" onClick={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo" className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-bold text-zinc-200 hover:bg-zinc-700">↪</button>
          </div>
        </section>
        </div>
      </div>

      {/* resize handle between monitors and timeline */}
      <div
        onPointerDown={startResizeTimeline}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize timeline"
        title="Drag to resize"
        className="h-1.5 shrink-0 cursor-row-resize bg-[#141416] transition hover:bg-blue-600"
      />

      {/* timeline */}
      <div style={{ height: timelineH }} className="flex shrink-0 flex-col overflow-hidden border-t border-zinc-800 bg-[#1b1b1e] p-2">
        <div className="mb-1.5 flex shrink-0 flex-wrap items-center gap-3 px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Timeline</h2>
          <nav className="flex items-center gap-1 text-[11px]" aria-label="Sequence breadcrumbs">
            <button
              type="button"
              onClick={() => exitToDepth(0)}
              className={`rounded px-1.5 py-0.5 font-semibold transition ${seqPath.length === 0 ? "bg-blue-600 text-white" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"}`}
            >
              Main
            </button>
            {seqPath.map((id, i) => (
              <span key={id} className="flex items-center gap-1">
                <span className="text-zinc-600">/</span>
                <button
                  type="button"
                  onClick={() => exitToDepth(i + 1)}
                  title={sequenceName(id)}
                  className={`max-w-28 truncate rounded px-1.5 py-0.5 font-semibold transition ${i === seqPath.length - 1 ? "bg-blue-600 text-white" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"}`}
                >
                  {sequenceName(id)}
                </button>
              </span>
            ))}
          </nav>
          <button
            type="button"
            onClick={nestSelected}
            disabled={!selectedId}
            title="Nest the selected clip into a new sequence"
            className="rounded-lg bg-zinc-800 px-2.5 py-1 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
          >
            Nest
          </button>
          <span className="text-[11px] tabular-nums text-zinc-500">
            {clips.length} clip{clips.length === 1 ? "" : "s"} · {formatTime(total)}
            {tool === "razor" && <span className="ml-2 font-bold text-blue-400">RAZOR — click a clip to split</span>}
          </span>
          {snapOn && (
            <span
              className="rounded bg-blue-600/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-300"
              title="Snapping is on (S)"
            >
              Snap
            </span>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <button type="button" onClick={() => setPxPerSec((v) => Math.max(8, Math.round(v / 1.25)))} className="rounded bg-zinc-800 px-2 py-1 text-xs font-bold text-zinc-300 hover:bg-zinc-700" title="Zoom out (-)">−</button>
            <input type="range" min="8" max="400" value={pxPerSec} onChange={(e) => setPxPerSec(parseInt(e.target.value, 10))} className="w-28 accent-blue-600" aria-label="Timeline zoom" />
            <button type="button" onClick={() => setPxPerSec((v) => Math.min(400, Math.round(v * 1.25)))} className="rounded bg-zinc-800 px-2 py-1 text-xs font-bold text-zinc-300 hover:bg-zinc-700" title="Zoom in (+)">+</button>
            <button type="button" onClick={fitZoom} className="rounded bg-zinc-800 px-2 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-700" title="Zoom to fit">Fit</button>
          </div>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <Timeline
          items={items}
          clips={clips}
          total={total}
          pxPerSec={pxPerSec}
          selectedId={selectedId}
          playheadRef={playheadRef}
          timeRef={playheadTimeRef}
          playing={playing}
          markers={markers}
          transitions={transitions}
          trackVis={trackVis}
          mixer={mixer}
          tool={tool}
          snapOn={snapOn}
          onSeek={seek}
          onSelect={select}
          onMoveClip={moveClip}
          onTrimEdge={trimEdge}
          onRazorClip={(id, t) => splitClipAt(id, t)}
          onApplyEffect={applyEffect}
          onBinDrop={binDrop}
          onTransitionDrop={applyTransition}
          onToggleLock={(t) => toggleTrack(t, "locked")}
          onToggleVisible={(t) => toggleTrack(t, "visible")}
          onToggleTrackSolo={(t) => toggleTrack(t, "solo")}
          onToggleBusMute={(b) => toggleBusMuteSolo(b, "muted")}
          onToggleBusSolo={(b) => toggleBusMuteSolo(b, "solo")}
          onMarkerDelete={deleteMarker}
          onEditStart={pushHistory}
          onOpenNest={openNest}
          onCut={cutClip}
          onCopy={copyClip}
          onPaste={pasteClip}
          canPaste={!!clipboard}
          onDeleteClip={(id) => deleteClip(id)}
          onRippleDelete={rippleDelete}
          onNest={nestSelected}
          onSetSpeed={setClipSpeed}
          onAutoReframe={(id, target) => void runAutoReframe(id, target)}
          onStabilize={(id) => void runStabilize(id)}
        />
        </div>
        <p className="mt-1.5 shrink-0 px-1 text-[11px] text-zinc-600">
          Click ruler / empty track to seek · drag clips to move (S snaps) · drag edges to trim · right-click a clip for cut/copy/paste/speed/effects · V select, C razor, T text, M marker, E export · J/K/L shuttle · I/O source marks · Del lift, Shift+Del ripple · ←/→ nudge or step · ? shortcuts
        </p>
      </div>

      {/* export dialog */}
      <ExportDialog
        open={showExport}
        onClose={() => setShowExport(false)}
        projectName={projectName}
        timelineDuration={total}
        webmSupported={
          typeof MediaRecorder !== "undefined" &&
          typeof canvasRef.current?.captureStream === "function"
        }
        jobs={jobs}
        queueRunning={queueRunning}
        onAddJob={addJob}
        onRemoveJob={removeJob}
        onRenderQueue={() => void renderQueue()}
        onCancelQueue={cancelQueue}
        onQuickWebm={quickWebmExport}
      />

      {/* export reward gate: finished renders unlock after 2 watched ads */}
      {gatedJob && (
        <RewardGate
          jobName={gatedJob.name}
          onUnlock={() => {
            const g = gatedJob;
            setGatedJob(null);
            const a = document.createElement("a");
            a.href = g.url;
            a.download = `${g.name}.${g.ext}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
          }}
          onCancel={() => setGatedJob(null)}
        />
      )}

      {/* toasts */}
      {errorMsg && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2">
          <div className="flex items-center gap-3 rounded-xl border border-red-900 bg-red-950 px-4 py-2.5 text-sm text-red-100 shadow-xl">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-red-300 hover:text-white" aria-label="Dismiss">×</button>
          </div>
        </div>
      )}

      {/* shortcuts dialog */}
      {showHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setShowHelp(false)}>
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-700 bg-[#1e1e21] p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Keyboard shortcuts</h3>
              <button type="button" onClick={() => setShowHelp(false)} className="rounded px-2 py-1 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="Close">×</button>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
              {[
                ["Space", "Play / pause"],
                ["J / K / L", "Shuttle reverse / pause / forward (repeat J or L for 2x, 4x, 8x)"],
                ["I / O", "Mark source In / Out in the Source Monitor"],
                ["V / C", "Selection / razor tool"],
                ["Ctrl+K", "Razor all tracks at playhead"],
                ["Ctrl+X / Ctrl+C / Ctrl+V", "Cut / copy / paste clip at the playhead"],
                ["S", "Toggle snapping"],
                ["M", "Add marker"],
                ["T", "New text clip"],
                ["E", "Export (MP4 / WebM)"],
                ["Del", "Lift (delete, leave gap)"],
                ["Shift+Del", "Ripple delete (close gap)"],
                ["← / →", "Step 1 frame (or nudge clip)"],
                ["Shift+← / →", "Step 1s (or nudge 5 frames)"],
                ["↑ / ↓", "Previous / next edit point"],
                ["Home / End", "Start / end of timeline"],
                ["+ / −", "Timeline zoom"],
                ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"],
                ["Ctrl+S", "Save project file"],
                ["Esc", "Close dialog / selection tool"],
              ].map(([k, d]) => (
                <div key={k} className="contents">
                  <dt className="font-mono font-bold text-blue-400">{k}</dt>
                  <dd className="text-zinc-300">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      <input
        ref={projectFileRef}
        type="file"
        accept="application/json,.clipmint.json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openProjectFile(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

