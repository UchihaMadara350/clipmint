"use client";

import type {
  Asset,
  BusId,
  Clip,
  ClipTransition,
  EffectInstance,
  ResolvedClip,
  Sequence,
  TextOverlay,
  TrackId,
  MixerState,
  TrackVis,
} from "./types";
import {
  BUS_IDS,
  VIDEO_TRACKS,
  busForTrack,
  clipEnd,
  evalKfs,
  evalMask,
  hash01,
  isVideoTrack,
  previousAdjacent,
  resolveClips,
  sourceTimeAt,
  speedAt,
  topClipAt,
  transitionProgress,
} from "./types";
import { applyColorWheelsPx, applyCurvesPx, buildCurveLut, WheelsParams } from "./color";
import { dbToGain, duckTargetAt } from "./audio";
import { disableWatermarkForExport, shouldPaintWatermark } from "./watermark";

/**
 * Pure easing helpers shared by the new transition presets. Pure: unit-tested
 * in tests/editor6.ts.
 */
export function easeOutCubic(p: number): number {
  const c = Math.max(0, Math.min(1, p));
  return 1 - Math.pow(1 - c, 3);
}

export function easeOutBack(p: number): number {
  const c = Math.max(0, Math.min(1, p));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

export function easeInQuad(p: number): number {
  const c = Math.max(0, Math.min(1, p));
  return c * c;
}

/**
 * VideoEngine — multitrack NLE compositor.
 *
 * - One pooled <video>/<audio> element per timeline clip (lazy). Elements
 *   are paused when their clip is inactive and pruned when clips are deleted.
 * - Render order: V1 → V2 → V3 (bottom to top), each with Motion
 *   (position/scale/rotation/opacity, keyframable), crop, and an effect stack.
 * - Transitions render at cuts between adjacent same-track clips.
 * - Audio: every element → its own clip gain → per-bus gain (VA/A1/A2) →
 *   master → analyser → destination (+ optional MediaStreamDestination).
 * - Text clips and captions are drawn directly on the canvas.
 */
export interface RenderEnv {
  items: ResolvedClip[];
  captions: TextOverlay[];
  transitions: ClipTransition[];
  trackVis: TrackVis;
  mixer: MixerState;
  /** All sequences; sequences[0] is the main timeline. Defaults to []. */
  sequences: Sequence[];
  /** Media assets for resolving nested-sequence clips. */
  assets: Asset[];
}

interface ElemRec {
  el: HTMLVideoElement;
  clipGain: GainNode | null;
  bus: BusId | null;
  /** Per-clip FX chain (EQ → compressor → makeup → duck → gate), live graph. */
  fx: {
    eq: BiquadFilterNode[];
    comp: DynamicsCompressorNode;
    makeup: GainNode;
    duck: GainNode;
    gate: GainNode;
  } | null;
  /** Live noise-gate envelope follower (null when no analyser tapped). */
  gateAn: AnalyserNode | null;
  gateEnv: number;
  /** Signature of clip.audioFx last applied to the live chain. */
  fxSig: string;
}

interface AudioGraph {
  ctx: AudioContext;
  master: GainNode;
  analyser: AnalyserNode;
  buses: Record<BusId, GainNode>;
  exportDest: MediaStreamAudioDestinationNode | null;
  /** Per-bus ducking gain (auto-ducking). */
  duckB: Record<BusId, GainNode>;
  /** Per-bus FX chain (EQ → compressor → makeup → gate). */
  busFx: Record<
    BusId,
    {
      eq: BiquadFilterNode[];
      comp: DynamicsCompressorNode;
      makeup: GainNode;
      gate: GainNode;
      gateAn: AnalyserNode;
    }
  >;
  busFxSig: Record<BusId, string>;
  /** Live bus noise-gate envelopes. */
  busGateEnv: Record<BusId, number>;
  limiter: DynamicsCompressorNode;
}

const FONT_STACK_FALLBACK = "sans-serif";

export class VideoEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private videos = new Map<string, ElemRec>();
  private images = new Map<string, HTMLImageElement>();
  private audio: AudioGraph | null = null;
  private lastBusGain: Record<BusId, number> = { VA: -1, A1: -1, A2: -1 };
  private playing = false;
  private disposed = false;
  private meterData: Uint8Array<ArrayBuffer> | null = null;
  /** Named offscreen canvas pool (masks, effect composites, nest renders). */
  private tmpPool = new Map<string, HTMLCanvasElement>();
  /** Active sets for the frame currently rendering (used by renderNest). */
  private frameActiveIds: Set<string> | null = null;
  private frameActiveItems: Map<string, { item: ResolvedClip; volScale: number }> | null = null;
  /** Full-resolution canvas size; the preview scale applies on top of it. */
  private fullW = 1280;
  private fullH = 720;
  /** Scratch buffer + wall-clock for the live noise-gate envelope followers. */
  private gateBuf: Float32Array<ArrayBuffer> | null = null;
  private lastGateWallT = 0;
  private previewScale: 1 | 0.5 | 0.25 = 1;
  /**
   * Preview-only anti-rip watermark. Painted at the end of render() ONLY —
   * renderFrameAccurate() clears it around its internal this.render() call
   * (via disableWatermarkForExport) so offline exports stay perfectly clean.
   */
  private watermarkPreview = true;
  /** Per-page-load session tag, embedded in the preview watermark. */
  private readonly previewTag: string = Math.random().toString(36).slice(2, 8);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is not supported in this browser.");
    this.ctx = ctx;
  }

  /** Full-resolution output size (export renders at this size). */
  setFullSize(w: number, h: number): void {
    this.fullW = Math.max(2, Math.round(w));
    this.fullH = Math.max(2, Math.round(h));
    this.applyCanvasSize();
  }

  /**
   * Preview resolution scale. The monitor canvas renders at
   * fullW*scale (CSS upscales it); offline export always renders full-res
   * because the exporter's engine instance never changes its scale.
   */
  setPreviewScale(s: 1 | 0.5 | 0.25): void {
    if (this.previewScale === s) return;
    this.previewScale = s;
    this.applyCanvasSize();
  }

  /**
   * Enables/disables the preview-only watermark. The export paths never
   * need this (renderFrameAccurate clears the flag internally), but the
   * WebM quick-export path records the live preview canvas via
   * captureStream — the coordinator can turn the watermark off for that
   * brief realtime-capture window and turn it back on afterwards.
   */
  setWatermarkPreview(on: boolean): void {
    this.watermarkPreview = on;
  }

  /** WatermarkFlag accessor for the pure guard helpers in ./watermark. */
  watermarkOn(): boolean {
    return this.watermarkPreview;
  }

  private applyCanvasSize(): void {
    const w = Math.max(2, Math.round(this.fullW * this.previewScale));
    const h = Math.max(2, Math.round(this.fullH * this.previewScale));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  /* ---------------- audio graph ---------------- */

  ensureAudio(): AudioContext | null {
    if (this.audio) {
      if (this.audio.ctx.state === "suspended") {
        void this.audio.ctx.resume().catch(() => undefined);
      }
      return this.audio.ctx;
    }
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const actx = new AC();
      const master = actx.createGain();
      master.gain.value = 1;
      const analyser = actx.createAnalyser();
      analyser.fftSize = 512;
      // Master limiter: brick-wall ceiling before the analyser/destination.
      const limiter = actx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      master.connect(limiter);
      limiter.connect(analyser);
      analyser.connect(actx.destination);
      const buses = {} as Record<BusId, GainNode>;
      const duckB = {} as Record<BusId, GainNode>;
      const busFx = {} as AudioGraph["busFx"];
      const busFxSig = { VA: "", A1: "", A2: "" } as Record<BusId, string>;
      for (const b of BUS_IDS) {
        const bg = actx.createGain();
        const duck = actx.createGain();
        const eqLow = actx.createBiquadFilter();
        eqLow.type = "lowshelf";
        eqLow.frequency.value = 200;
        const eqMid = actx.createBiquadFilter();
        eqMid.type = "peaking";
        eqMid.frequency.value = 1000;
        const eqHigh = actx.createBiquadFilter();
        eqHigh.type = "highshelf";
        eqHigh.frequency.value = 6000;
        const comp = actx.createDynamicsCompressor();
        const makeup = actx.createGain();
        const gate = actx.createGain();
        gate.gain.value = 1;
        const gateAn = actx.createAnalyser();
        gateAn.fftSize = 512;
        bg.connect(duck);
        duck.connect(eqLow);
        eqLow.connect(eqMid);
        eqMid.connect(eqHigh);
        eqHigh.connect(comp);
        comp.connect(makeup);
        makeup.connect(gateAn); // passive tap for the bus gate envelope
        makeup.connect(gate);
        gate.connect(master);
        buses[b] = bg;
        duckB[b] = duck;
        busFx[b] = { eq: [eqLow, eqMid, eqHigh], comp, makeup, gate, gateAn };
      }
      this.audio = {
        ctx: actx,
        master,
        analyser,
        buses,
        exportDest: null,
        duckB,
        busFx,
        busFxSig,
        busGateEnv: { VA: 1, A1: 1, A2: 1 },
        limiter,
      };
      this.meterData = new Uint8Array(
        analyser.fftSize,
      ) as unknown as Uint8Array<ArrayBuffer>;
      // Hook any elements created before the graph existed.
      for (const [id, rec] of this.videos) this.hookAudio(id, rec);
      if (actx.state === "suspended") {
        void actx.resume().catch(() => undefined);
      }
      return actx;
    } catch {
      return null;
    }
  }

  private hookAudio(clipId: string, rec: ElemRec): void {
    if (!this.audio || rec.clipGain) return;
    try {
      const actx = this.audio.ctx;
      const src = actx.createMediaElementSource(rec.el);
      // Per-clip FX chain: EQ (3-band) → compressor → makeup → duck → clip gain.
      const eqLow = actx.createBiquadFilter();
      eqLow.type = "lowshelf";
      eqLow.frequency.value = 200;
      const eqMid = actx.createBiquadFilter();
      eqMid.type = "peaking";
      eqMid.frequency.value = 1000;
      const eqHigh = actx.createBiquadFilter();
      eqHigh.type = "highshelf";
      eqHigh.frequency.value = 6000;
      const comp = actx.createDynamicsCompressor();
      const makeup = actx.createGain();
      const duck = actx.createGain();
      const gate = actx.createGain();
      gate.gain.value = 1;
      const gateAn = actx.createAnalyser();
      gateAn.fftSize = 512;
      const g = actx.createGain();
      g.gain.value = 0;
      src.connect(eqLow);
      eqLow.connect(eqMid);
      eqMid.connect(eqHigh);
      eqHigh.connect(comp);
      comp.connect(makeup);
      makeup.connect(gateAn); // passive tap for the gate envelope follower
      makeup.connect(duck);
      duck.connect(gate);
      gate.connect(g);
      // Bus connection happens per-frame (tracks can change).
      g.connect(this.audio.buses.VA);
      rec.clipGain = g;
      rec.fx = { eq: [eqLow, eqMid, eqHigh], comp, makeup, duck, gate };
      rec.gateAn = gateAn;
      rec.gateEnv = 1;
      rec.fxSig = "";
      rec.bus = "VA";
    } catch {
      /* element already had a source — leave unhooked */
      rec.fx = null;
    }
  }

  connectExportDest(): MediaStreamAudioDestinationNode | null {
    if (!this.audio) return null;
    if (!this.audio.exportDest) {
      this.audio.exportDest = this.audio.ctx.createMediaStreamDestination();
      this.audio.master.connect(this.audio.exportDest);
    }
    return this.audio.exportDest;
  }

  disconnectExportDest(): void {
    if (this.audio && this.audio.exportDest) {
      try {
        this.audio.master.disconnect(this.audio.exportDest);
      } catch {
        /* already disconnected */
      }
      this.audio.exportDest = null;
    }
  }

  /** The program-monitor canvas (used by the Scopes panel). */
  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /** Master output level 0..1 for the mixer meter. */
  getLevel(): number {
    if (!this.audio || !this.meterData) return 0;
    this.audio.analyser.getByteTimeDomainData(this.meterData);
    let sum = 0;
    for (let i = 0; i < this.meterData.length; i++) {
      const v = (this.meterData[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.meterData.length) * 2.4);
  }

  setPlaying(p: boolean): void {
    this.playing = p;
    if (!p) {
      for (const [, rec] of this.videos) rec.el.pause();
    }
  }

  /**
   * Video clips that need precise seeking for a frame-accurate render at t.
   * Recurses into nested sequences; keys are path-prefixed for the element pool.
   */
  private seekTargets(
    t: number,
    env: RenderEnv,
  ): { item: ResolvedClip; key: string }[] {
    const out: { item: ResolvedClip; key: string }[] = [];
    const seen = new Set<string>();
    const walk = (
      items: ResolvedClip[],
      tLocal: number,
      startOff: number,
      nestStack: string[],
      keyPrefix: string,
    ): void => {
      for (const track of VIDEO_TRACKS) {
        if (!env.trackVis[track].visible) continue;
        const top = topClipAt(items, track, tLocal);
        if (
          !top ||
          top.clip.kind === "adjustment" ||
          top.clip.kind === "text" ||
          top.clip.kind === "audio" ||
          top.clip.kind === "image"
        )
          continue;
        const key = keyPrefix ? `${keyPrefix}>${top.clip.id}` : top.clip.id;
        if (top.clip.nestId) {
          const seq = (env.sequences ?? []).find((s) => s.id === top.clip.nestId);
          if (seq && !nestStack.includes(seq.id)) {
            walk(
              resolveClips(seq.clips, env.assets),
              tLocal - top.start,
              startOff + top.start,
              [...nestStack, seq.id],
              key,
            );
          }
          continue;
        }
        const cands = [top];
        const tr = env.transitions.find((x) => x.clipId === top.clip.id);
        if (tr) {
          const prev = previousAdjacent(items, top);
          if (prev && tLocal >= top.start - tr.duration && tLocal < top.start)
            cands.push(prev);
        }
        for (const c of cands) {
          const ck = keyPrefix ? `${keyPrefix}>${c.clip.id}` : c.clip.id;
          if (!seen.has(ck)) {
            seen.add(ck);
            out.push({ item: { ...c, start: c.start + startOff }, key: ck });
          }
        }
      }
    };
    walk(env.items, t, 0, [], "");
    return out;
  }

  /**
   * Render one frame offline with exact seeks (for MP4 export). Awaits every
   * video element's seek so the drawn frame matches timeline time t exactly,
   * including time-remapped clips. Does not start playback.
   */
  async renderFrameAccurate(t: number, env: RenderEnv): Promise<void> {
    if (this.disposed) return;
    const jobs: Promise<void>[] = [];
    for (const { item, key } of this.seekTargets(t, env)) {
      const v = this.elFor(item, key);
      if (!v) continue;
      const srcTime = sourceTimeAt(item.clip, Math.max(0, t - item.start));
      const dur = v.duration;
      const clamped = Math.max(
        0,
        isFinite(dur) && dur > 0 ? Math.min(srcTime, dur - 0.04) : srcTime,
      );
      if (v.readyState < 2 || Math.abs(v.currentTime - clamped) > 1 / 120) {
        jobs.push(
          new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              window.clearTimeout(to);
              v.removeEventListener("seeked", finish);
              resolve();
            };
            const to = window.setTimeout(finish, 2500);
            v.addEventListener("seeked", finish);
            try {
              v.currentTime = clamped;
            } catch {
              finish();
            }
          }),
        );
      }
    }
    await Promise.all(jobs);
    const was = this.playing;
    this.playing = false;
    try {
      // Offline export: watermark flag is forced off for the internal
      // this.render() call and restored afterwards, even on throw — so
      // exports stay perfectly clean. renderFrameAccurate has no other
      // paint path (seeks happen above; encoding reads the canvas after).
      disableWatermarkForExport(this, () => this.render(t, env));
    } finally {
      this.playing = was;
    }
  }

  /* ---------------- element pool ---------------- */

  private elFor(item: ResolvedClip, key: string = item.clip.id): HTMLVideoElement | null {
    const { clip, asset } = item;
    if (!asset || asset.missing || !asset.url) return null;
    if (clip.kind === "image" || clip.kind === "text") return null;
    let rec = this.videos.get(key);
    if (!rec) {
      const el = document.createElement("video");
      el.preload = "auto";
      el.playsInline = true;
      rec = { el, clipGain: null, bus: null, fx: null, fxSig: "", gateAn: null, gateEnv: 1 };
      this.videos.set(key, rec);
      if (this.audio) this.hookAudio(key, rec);
    }
    const v = rec.el;
    if (v.dataset.assetId !== asset.id) {
      v.dataset.assetId = asset.id;
      v.src = asset.url;
      v.playbackRate = clip.speed;
    } else if (Math.abs(v.playbackRate - clip.speed) > 0.01) {
      v.playbackRate = clip.speed;
    }
    return v;
  }

  private seekMedia(v: HTMLVideoElement, time: number): void {
    try {
      const dur = v.duration;
      const t = Math.max(
        0,
        isFinite(dur) && dur > 0 ? Math.min(time, dur - 0.04) : time,
      );
      const vv = v as HTMLVideoElement & { fastSeek?: (t: number) => void };
      if (typeof vv.fastSeek === "function") vv.fastSeek(t);
      else v.currentTime = t;
    } catch {
      /* harmless */
    }
  }

  /** Sync an element to the clip's source time at timeline time t. */
  private syncElement(
    rec: ElemRec,
    item: ResolvedClip,
    t: number,
    audible: boolean,
  ): void {
    const { clip } = item;
    const v = rec.el;
    const localT = t - item.start;
    // Frame-accurate source mapping through the time-remap curve.
    const srcTime = sourceTimeAt(clip, Math.max(0, localT));
    const wantRate = speedAt(clip, Math.max(0, localT));
    if (Math.abs(v.playbackRate - wantRate) > 0.02) {
      try {
        v.playbackRate = wantRate;
      } catch {
        /* ignore */
      }
    }
    if (this.playing) {
      if (v.paused && audible) void v.play().catch(() => undefined);
      if (!v.seeking && v.readyState >= 1) {
        if (Math.abs(v.currentTime - srcTime) > 0.35) this.seekMedia(v, srcTime);
      }
    } else {
      if (v.readyState >= 1 && Math.abs(v.currentTime - srcTime) > 0.03) {
        this.seekMedia(v, srcTime);
      }
    }
  }

  private ensureImage(asset: Asset): HTMLImageElement | null {
    if (!asset.url) return null;
    let img = this.images.get(asset.id);
    if (!img) {
      img = new Image();
      img.src = asset.url;
      this.images.set(asset.id, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  /* ---------------- main render ---------------- */

  render(t: number, env: RenderEnv): void {
    if (this.disposed) return;
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);

    const videoSolo = VIDEO_TRACKS.some((tr) => env.trackVis[tr].solo);
    const activeIds = new Set<string>();
    const activeItems = new Map<string, { item: ResolvedClip; volScale: number }>();
    this.frameActiveIds = activeIds;
    this.frameActiveItems = activeItems;
    try {
      this.renderTimelineInto(t, env.items, env, [], "", activeIds, activeItems);
    } finally {
      this.frameActiveIds = null;
      this.frameActiveItems = null;
    }

    this.drawCaptions(t, env.captions, W, H);
    // Preview-only anti-rip watermark (skipped during offline export).
    if (shouldPaintWatermark(this)) this.drawPreviewWatermark(ctx, W, H);
    ctx.restore();

    // Pause elements that are no longer under the playhead.
    for (const [id, rec] of this.videos) {
      if (!activeIds.has(id) && !rec.el.paused) rec.el.pause();
    }
    this.pruneElements(env.items, env.sequences ?? []);
    this.updateAudio(t, env, activeItems);
  }

  /**
   * Render one timeline level (main or nested): per-track top clips with
   * transitions, then that level's adjustment layers. Draws into this.ctx,
   * so nested sequences temporarily swap the context (see renderNest).
   */
  private renderTimelineInto(
    t: number,
    items: ResolvedClip[],
    env: RenderEnv,
    nestStack: string[],
    keyPrefix: string,
    activeIds: Set<string>,
    activeItems: Map<string, { item: ResolvedClip; volScale: number }>,
  ): void {
    const videoSolo = VIDEO_TRACKS.some((tr) => env.trackVis[tr].solo);
    for (const track of [...VIDEO_TRACKS].reverse()) {
      // reverse → V1 first (bottom layer)
      const vis = env.trackVis[track];
      if (!vis.visible) continue;
      if (videoSolo && !vis.solo) continue;
      const top = topClipAt(items, track, t);
      if (!top) continue;
      if (top.clip.kind === "adjustment") continue; // applied as a full-frame pass below
      const key = keyPrefix ? `${keyPrefix}>${top.clip.id}` : top.clip.id;
      const tr = env.transitions.find((x) => x.clipId === top.clip.id);
      const prev = tr ? previousAdjacent(items, top) : null;
      if (tr && prev && t >= top.start - tr.duration && t < top.start) {
        this.drawTransition(track, prev, top, tr, t, env, activeIds, activeItems, nestStack, keyPrefix);
      } else {
        this.prepareItem(top, t, env, activeIds, activeItems, nestStack, key, 1);
        this.drawItem(top, t, 1, env, nestStack, key);
      }
    }

    this.applyAdjustmentLayers(t, items, env);
  }

  /**
   * Render a nested sequence into an offscreen canvas (program size).
   * Cycle-guarded: returns null when the sequence references itself.
   */
  private renderNest(
    item: ResolvedClip,
    t: number,
    env: RenderEnv,
    nestStack: string[],
    keyPrefix: string,
  ): HTMLCanvasElement | null {
    const seq = (env.sequences ?? []).find((s) => s.id === item.clip.nestId);
    if (!seq || nestStack.includes(seq.id)) return null;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const localT = Math.max(0, t - item.start);
    const subItems = resolveClips(seq.clips, env.assets);
    const sub = this.poolCanvas(`nest${nestStack.length}`, W, H);
    const sctx = sub.getContext("2d");
    if (!sctx) return null;
    const realCtx = this.ctx;
    this.ctx = sctx;
    try {
      sctx.save();
      sctx.fillStyle = "#000";
      sctx.fillRect(0, 0, W, H);
      const ids = this.frameActiveIds ?? new Set<string>();
      const items = this.frameActiveItems ?? new Map();
      this.renderTimelineInto(localT, subItems, env, [...nestStack, seq.id], keyPrefix, ids, items);
      sctx.restore();
    } finally {
      this.ctx = realCtx;
    }
    return sub;
  }

  /** Ensure media element exists + is synced; record as active. */
  private prepareItem(
    item: ResolvedClip,
    t: number,
    env: RenderEnv,
    activeIds: Set<string>,
    activeItems: Map<string, { item: ResolvedClip; volScale: number }>,
    nestStack: string[] = [],
    key: string = item.clip.id,
    volScale = 1,
  ): void {
    const { clip } = item;
    if (clip.nestId) {
      // Recurse so nested audio (and video) elements are prepared with path keys.
      const seq = (env.sequences ?? []).find((s) => s.id === clip.nestId);
      if (!seq || nestStack.includes(seq.id)) return;
      const localT = Math.max(0, t - item.start);
      const subItems = resolveClips(seq.clips, env.assets);
      for (const sub of subItems) {
        if (sub.start > localT || localT >= sub.end) continue;
        this.prepareItem(
          { ...sub, start: sub.start + item.start },
          t,
          env,
          activeIds,
          activeItems,
          [...nestStack, seq.id],
          `${key}>${sub.clip.id}`,
          volScale * (clip.volume / 100),
        );
      }
      return;
    }
    if (clip.kind === "video" || clip.kind === "audio") {
      const v = this.elFor(item, key);
      const r = this.videos.get(key);
      if (v && r) {
        activeIds.add(key);
        activeItems.set(key, { item, volScale });
        this.syncElement(r, item, t, true);
        // Re-route if the clip changed tracks.
        const want = busForTrack(clip.track);
        if (this.audio && r.clipGain && r.bus !== want) {
          try {
            r.clipGain.disconnect();
            r.clipGain.connect(this.audio.buses[want]);
            r.bus = want;
          } catch {
            /* ignore */
          }
        }
      }
    }
    void env;
  }

  private drawTransition(
    track: TrackId,
    A: ResolvedClip,
    B: ResolvedClip,
    tr: ClipTransition,
    t: number,
    env: RenderEnv,
    activeIds: Set<string>,
    activeItems: Map<string, { item: ResolvedClip; volScale: number }>,
    nestStack: string[] = [],
    keyPrefix = "",
  ): void {
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    const p = transitionProgress(t, B.start, tr.duration);
    const keyA = keyPrefix ? `${keyPrefix}>${A.clip.id}` : A.clip.id;
    const keyB = keyPrefix ? `${keyPrefix}>${B.clip.id}` : B.clip.id;
    this.prepareItem(A, t, env, activeIds, activeItems, nestStack, keyA, 1);
    this.prepareItem(B, t, env, activeIds, activeItems, nestStack, keyB, 1);
    switch (tr.type) {
      case "dissolve":
        this.drawItem(A, t, 1 - p, env, nestStack, keyA);
        this.drawItem(B, t, p, env, nestStack, keyB);
        break;
      case "dip-black":
      case "dip-white": {
        const col = tr.type === "dip-black" ? "#000" : "#fff";
        if (p < 0.5) {
          this.drawItem(A, t, 1, env, nestStack, keyA);
          ctx.save();
          ctx.globalAlpha = p * 2;
          ctx.fillStyle = col;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        } else {
          this.drawItem(B, t, 1, env, nestStack, keyB);
          ctx.save();
          ctx.globalAlpha = (1 - p) * 2;
          ctx.fillStyle = col;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        }
        break;
      }
      case "wipe":
        this.drawItem(A, t, 1, env, nestStack, keyA);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W * p, H);
        ctx.clip();
        this.drawItem(B, t, 1, env, nestStack, keyB);
        ctx.restore();
        break;
      case "slide":
        this.drawItem(A, t, 1, env, nestStack, keyA);
        ctx.save();
        ctx.translate(W * (1 - p), 0);
        this.drawItem(B, t, 1, env, nestStack, keyB);
        ctx.restore();
        break;
      case "zoom":
        this.drawItem(A, t, 1 - p, env, nestStack, keyA);
        ctx.save();
        ctx.translate(W / 2, H / 2);
        const z = 1 + (1 - p) * 0.9;
        ctx.scale(z, z);
        ctx.translate(-W / 2, -H / 2);
        this.drawItem(B, t, p, env, nestStack, keyB);
        ctx.restore();
        break;
      case "whip-pan": {
        // Fast directional move: A accelerates out left, B whips in from
        // the right with a slight overshoot. Streak ghosts sell the speed.
        const aOut = easeInQuad(p);
        const bIn = easeOutCubic(p);
        const over = Math.sin(bIn * Math.PI) * W * 0.03;
        ctx.save();
        ctx.translate(-W * aOut * 1.25, 0);
        this.drawItem(A, t, Math.max(0, 1 - p * 1.6), env, nestStack, keyA);
        ctx.restore();
        for (const [dx, al] of [
          [-14, 0.12],
          [-28, 0.06],
        ] as const) {
          ctx.save();
          ctx.globalAlpha = al * (1 - p);
          ctx.translate(W * (1 - bIn) + dx, 0);
          this.drawItem(B, t, 1, env, nestStack, keyB);
          ctx.restore();
        }
        ctx.save();
        ctx.translate(W * (1 - bIn) + over, 0);
        this.drawItem(B, t, 1, env, nestStack, keyB);
        ctx.restore();
        break;
      }
      case "zoom-punch": {
        // B punches in from small with a springy ease-out-back; A fades fast.
        this.drawItem(A, t, Math.max(0, 1 - p * 1.5), env, nestStack, keyA);
        const s = 0.12 + 0.88 * easeOutBack(p);
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.scale(s, s);
        ctx.translate(-W / 2, -H / 2);
        this.drawItem(B, t, Math.min(1, p * 3), env, nestStack, keyB);
        ctx.restore();
        break;
      }
      case "blur-dissolve": {
        // Crossfade with blur peaking mid-transition.
        const cA = this.renderItemToCanvas(A, t, 1, env, nestStack, keyA, "trBlurA");
        const cB = this.renderItemToCanvas(B, t, 1, env, nestStack, keyB, "trBlurB");
        const blur = Math.round(Math.sin(p * Math.PI) * 22);
        ctx.save();
        if (blur > 0) ctx.filter = `blur(${blur}px)`;
        ctx.globalAlpha = Math.max(0, 1 - p);
        ctx.drawImage(cA, 0, 0);
        ctx.globalAlpha = Math.max(0, p);
        ctx.drawImage(cB, 0, 0);
        ctx.restore();
        break;
      }
      case "flash": {
        // Bright flash peaks mid-transition (dip-through-white with glow).
        this.drawItem(A, t, Math.max(0, 1 - p * 1.4), env, nestStack, keyA);
        this.drawItem(B, t, Math.min(1, Math.max(0, (p - 0.35) / 0.65)), env, nestStack, keyB);
        const glow = Math.sin(p * Math.PI);
        if (glow > 0.01) {
          ctx.save();
          ctx.globalAlpha = glow * 0.95;
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        }
        break;
      }
      case "spin": {
        // A spins out shrinking, B spins in growing — opposite directions.
        ctx.save();
        ctx.translate(W / 2, H / 2);
        const ra = (-p * Math.PI) / 1.4;
        const sa = 1 - p * 0.45;
        ctx.rotate(ra);
        ctx.scale(sa, sa);
        ctx.translate(-W / 2, -H / 2);
        this.drawItem(A, t, Math.max(0, 1 - p * 1.3), env, nestStack, keyA);
        ctx.restore();
        ctx.save();
        ctx.translate(W / 2, H / 2);
        const rb = ((1 - easeOutCubic(p)) * Math.PI) / 1.4;
        const sb = 0.55 + 0.45 * easeOutCubic(p);
        ctx.rotate(rb);
        ctx.scale(sb, sb);
        ctx.translate(-W / 2, -H / 2);
        this.drawItem(B, t, Math.min(1, p * 2.2), env, nestStack, keyB);
        ctx.restore();
        break;
      }
      case "glitch": {
        // Deterministic slice-swap glitch: no Math.random in the render path,
        // so preview and offline export produce identical frames.
        const cA = this.renderItemToCanvas(A, t, 1, env, nestStack, keyA, "trGlitchA");
        const cB = this.renderItemToCanvas(B, t, 1, env, nestStack, keyB, "trGlitchB");
        const fi = Math.floor(p * 24);
        const amp = Math.sin(p * Math.PI); // 0 at the ends, 1 mid-transition
        const slices = 9;
        ctx.save();
        ctx.drawImage(cA, 0, 0);
        for (let i = 0; i < slices; i++) {
          const sh = H / slices;
          const sy = i * sh;
          const r = hash01(fi * 97 + i * 13 + 7);
          const useB = r < 0.15 + p * 0.7;
          const dx = Math.round((hash01(fi * 31 + i * 7 + 3) - 0.5) * 60 * amp);
          const src = useB ? cB : cA;
          const jitter = amp > 0.02 && r > 0.82 ? Math.round((r - 0.82) * 40 * amp) : 0;
          ctx.drawImage(src, 0, sy, W, sh, dx, sy + jitter, W, sh);
        }
        // Chromatic edge flicker at the peak.
        if (amp > 0.55) {
          ctx.globalAlpha = (amp - 0.55) * 1.2;
          ctx.globalCompositeOperation = "lighter";
          ctx.drawImage(cB, Math.round(6 * amp), 0);
          ctx.globalAlpha = (amp - 0.55) * 0.8;
          ctx.drawImage(cA, Math.round(-6 * amp), 0);
        }
        ctx.restore();
        break;
      }
    }
    void track;
  }

  /**
   * Render one item into a pooled offscreen canvas (same size as the program
   * canvas) by temporarily swapping this.ctx. Used by transitions that need
   * per-side compositing (blur-dissolve, glitch). Reentrancy-safe via the
   * same save/restore pattern as renderNest.
   */
  private renderItemToCanvas(
    item: ResolvedClip,
    t: number,
    alpha: number,
    env: RenderEnv,
    nestStack: string[] = [],
    key: string = item.clip.id,
    poolName: string,
  ): HTMLCanvasElement {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const c = this.poolCanvas(poolName, W, H);
    const cctx = c.getContext("2d");
    if (!cctx) return c;
    cctx.clearRect(0, 0, W, H);
    const realCtx = this.ctx;
    this.ctx = cctx;
    try {
      this.drawItem(item, t, alpha, env, nestStack, key);
    } finally {
      this.ctx = realCtx;
    }
    return c;
  }

  /* ---------------- clip drawing ---------------- */

  /** CSS filter string for a single effect ("" when handled as a draw pass). */
  private buildFilterForEffect(e: EffectInstance): string {
    const p = e.params;
    switch (e.type) {
      case "brightness-contrast":
        return `brightness(${(1 + (p.brightness ?? 0) / 100).toFixed(3)}) contrast(${(1 + (p.contrast ?? 0) / 100).toFixed(3)})`;
      case "saturation":
        return `saturate(${((p.saturation ?? 100) / 100).toFixed(3)})`;
      case "grayscale":
        return `grayscale(${((p.amount ?? 100) / 100).toFixed(3)})`;
      case "sepia":
        return `sepia(${((p.amount ?? 80) / 100).toFixed(3)})`;
      case "blur":
        return (p.radius ?? 0) > 0 ? `blur(${(p.radius ?? 0).toFixed(1)}px)` : "";
      case "temperature": {
        const temp = p.temperature ?? 0;
        const tint = p.tint ?? 0;
        const parts: string[] = [];
        if (temp > 0) parts.push(`sepia(${((temp / 100) * 0.45).toFixed(3)})`);
        else if (temp < 0)
          parts.push(
            `sepia(${((-temp / 100) * 0.25).toFixed(3)}) hue-rotate(${((temp * 0.6).toFixed(1))}deg)`,
          );
        if (tint !== 0) parts.push(`hue-rotate(${(tint * 0.9).toFixed(1)}deg)`);
        return parts.join(" ");
      }
      case "vignette":
      case "mirror":
      case "chroma":
      case "color-wheels":
      case "rgb-curves":
        return ""; // handled as draw passes, not ctx.filter
    }
  }

  private buildFilter(clip: Clip, fxFilter?: (fx: EffectInstance) => boolean): string {
    const parts: string[] = [];
    for (const e of clip.effects) {
      if (fxFilter && !fxFilter(e)) continue;
      const f = this.buildFilterForEffect(e);
      if (f) parts.push(f);
    }
    return parts.length > 0 ? parts.join(" ") : "none";
  }

  private drawItem(
    item: ResolvedClip,
    t: number,
    alpha: number,
    env: RenderEnv,
    nestStack: string[] = [],
    key: string = item.clip.id,
  ): void {
    const { canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    const { clip, asset } = item;
    const localT = Math.max(0, t - item.start);

    const x = evalKfs(clip.kfs.x, clip.posX, localT);
    const y = evalKfs(clip.kfs.y, clip.posY, localT);
    const scale = Math.max(0.1, evalKfs(clip.kfs.scale, clip.scale, localT));
    const rot = evalKfs(clip.kfs.rotation, clip.rotation, localT);
    const op = (evalKfs(clip.kfs.opacity, clip.opacity, localT) / 100) * alpha;
    if (op <= 0.003) return;

    if (clip.kind === "text") {
      this.drawTextClip(item, t, op, x, y, scale);
      return;
    }
    if (clip.kind === "audio" || clip.kind === "adjustment") return; // no picture of their own

    // Resolve the layer's picture: nested sequence composite or media element.
    let media: CanvasImageSource | null = null;
    let mw = 0;
    let mh = 0;
    let noCrop = false;
    if (clip.nestId) {
      const sub = this.renderNest(item, t, env, nestStack, key);
      if (!sub) {
        this.drawOffline(item, op);
        return;
      }
      media = sub;
      mw = W;
      mh = H;
      noCrop = true;
    } else {
      if (!asset || asset.missing || !asset.url) {
        this.drawOffline(item, op);
        return;
      }
      const r = this.resolveLayerMedia(item, key);
      if (!r) return;
      media = r.media;
      mw = r.mw;
      mh = r.mh;
    }

    const unmasked = (fx: EffectInstance) =>
      !fx.mask || !clip.masks.some((m) => m.id === fx.mask!.maskId);
    // Effects needing the composite pipeline: masked effects + full-frame
    // pixel draw passes (color wheels / RGB curves).
    const stackFx = clip.effects.filter(
      (fx) => !unmasked(fx) || fx.type === "color-wheels" || fx.type === "rgb-curves",
    );
    const plainChroma =
      stackFx.some((fx) => fx.type === "chroma")
        ? undefined
        : clip.effects.find((e) => e.type === "chroma" && unmasked(e));

    if (stackFx.length === 0 && !plainChroma) {
      // Fast path: direct draw with CSS filters.
      this.paintLayerMedia(this.ctx, media, mw, mh, noCrop, item, t, op, W, H, x, y, scale, rot, unmasked);
      return;
    }

    // Composite path: base layer on an offscreen canvas, then each stack
    // effect applied and composited through its mask (or full-frame).
    const acc = this.poolCanvas("fxacc", W, H);
    const actx = acc.getContext("2d");
    if (!actx) {
      this.paintLayerMedia(this.ctx, media, mw, mh, noCrop, item, t, op, W, H, x, y, scale, rot, unmasked);
      return;
    }
    actx.clearRect(0, 0, W, H);
    this.paintLayerMedia(actx, media, mw, mh, noCrop, item, t, op, W, H, x, y, scale, rot, unmasked);
    if (plainChroma) this.chromaKeyPass(plainChroma, actx, W, H);
    const tmp = this.poolCanvas("fxtmp", W, H);
    const m = this.poolCanvas("fxm", W, H);
    for (const fx of stackFx) {
      const tctx = tmp.getContext("2d");
      if (!tctx) continue;
      tctx.clearRect(0, 0, W, H);
      tctx.drawImage(acc, 0, 0);
      this.applySingleEffect(fx, tmp, W, H);
      const mref =
        fx.mask && clip.masks.some((mm) => mm.id === fx.mask!.maskId) ? fx.mask! : null;
      if (mref) {
        const mc = this.buildMaskCanvas(clip, mref.maskId, localT, W, H);
        if (!mc) continue;
        const mctx = m.getContext("2d");
        if (!mctx) continue;
        mctx.clearRect(0, 0, W, H);
        mctx.drawImage(tmp, 0, 0);
        mctx.globalCompositeOperation =
          mref.mode === "inside" ? "destination-in" : "destination-out";
        mctx.drawImage(mc, 0, 0, W, H);
        mctx.globalCompositeOperation = "source-over";
        actx.drawImage(m, 0, 0);
      } else {
        actx.clearRect(0, 0, W, H);
        actx.drawImage(tmp, 0, 0);
      }
    }
    this.ctx.drawImage(acc, 0, 0);
  }

  /** Resolve a clip's media (video element / image) for layer painting. */
  private resolveLayerMedia(
    item: ResolvedClip,
    key: string,
  ): { media: CanvasImageSource; mw: number; mh: number } | null {
    const { clip, asset } = item;
    if (!asset || asset.missing || !asset.url) return null;
    let media: CanvasImageSource | null = null;
    let mw = 0;
    let mh = 0;
    if (clip.kind === "image") {
      const img = this.ensureImage(asset);
      if (img) {
        media = img;
        mw = img.naturalWidth;
        mh = img.naturalHeight;
      }
    } else {
      const rec = this.videos.get(key);
      const v = rec?.el;
      if (v && v.readyState >= 2 && v.videoWidth > 0) {
        media = v;
        mw = v.videoWidth;
        mh = v.videoHeight;
      }
    }
    if (!media || mw <= 0 || mh <= 0) return null;
    return { media, mw, mh };
  }

  /** Draw a media layer (motion, crop, effect stack, vignette) into ctx2d. */
  private drawLayer(
    ctx2d: CanvasRenderingContext2D,
    item: ResolvedClip,
    t: number,
    op: number,
    W: number,
    H: number,
    x: number,
    y: number,
    scale: number,
    rot: number,
    key: string = item.clip.id,
    fxFilter?: (fx: EffectInstance) => boolean,
  ): void {
    const r = this.resolveLayerMedia(item, key);
    if (!r) return;
    this.paintLayerMedia(ctx2d, r.media, r.mw, r.mh, false, item, t, op, W, H, x, y, scale, rot, fxFilter);
  }

  /**
   * Paint resolved media with motion/crop/CSS effects/vignette.
   * fxFilter selects which effects participate (for masked-effect compositing).
   */
  private paintLayerMedia(
    ctx2d: CanvasRenderingContext2D,
    media: CanvasImageSource,
    mw: number,
    mh: number,
    noCrop: boolean,
    item: ResolvedClip,
    t: number,
    op: number,
    W: number,
    H: number,
    x: number,
    y: number,
    scale: number,
    rot: number,
    fxFilter?: (fx: EffectInstance) => boolean,
  ): void {
    const { clip } = item;
    void t;
    const pass = (fx: EffectInstance) => !fxFilter || fxFilter(fx);

    // Crop (source rect).
    const sx = noCrop ? 0 : (mw * Math.min(49, Math.max(0, clip.cropL))) / 100;
    const sy = noCrop ? 0 : (mh * Math.min(49, Math.max(0, clip.cropT))) / 100;
    const sw = noCrop
      ? mw
      : (mw * (100 - Math.min(98, Math.max(0, clip.cropL + clip.cropR)))) / 100;
    const sh = noCrop
      ? mh
      : (mh * (100 - Math.min(98, Math.max(0, clip.cropT + clip.cropB)))) / 100;
    if (sw <= 0 || sh <= 0) return;

    // Cover-fit, then user scale, centered at (x%, y%).
    const cover = Math.max(W / sw, H / sh);
    const dw = sw * cover * (scale / 100);
    const dh = sh * cover * (scale / 100);
    const dx = (W * x) / 100 - dw / 2;
    const dy = (H * y) / 100 - dh / 2;

    const mir = clip.effects.find((e) => e.type === "mirror" && pass(e));

    ctx2d.save();
    ctx2d.globalAlpha = Math.max(0, Math.min(1, op));
    ctx2d.filter = this.buildFilter(clip, pass);
    ctx2d.translate(dx + dw / 2, dy + dh / 2);
    ctx2d.rotate((rot * Math.PI) / 180);
    if (mir) {
      if (mir.params.horizontal) ctx2d.scale(-1, 1);
      if (mir.params.vertical) ctx2d.scale(1, -1);
    }
    ctx2d.drawImage(media, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    ctx2d.restore();

    // Vignette pass (per-layer, before upper layers draw).
    const vig = clip.effects.find((e) => e.type === "vignette" && pass(e));
    if (vig && (vig.params.amount ?? 0) > 0) {
      const amt = Math.max(0, Math.min(1, (vig.params.amount ?? 0) / 100));
      const g = ctx2d.createRadialGradient(
        W / 2, H / 2, Math.min(W, H) * 0.35,
        W / 2, H / 2, Math.max(W, H) * 0.75,
      );
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${(amt * 0.85).toFixed(3)})`);
      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, Math.min(1, op));
      ctx2d.fillStyle = g;
      ctx2d.fillRect(0, 0, W, H);
      ctx2d.restore();
    }
  }

  private tmp: HTMLCanvasElement | null = null;

  /** Pooled offscreen canvas sized to the program monitor. */
  private tempCanvas(W: number, H: number): HTMLCanvasElement {
    if (!this.tmp) this.tmp = document.createElement("canvas");
    if (this.tmp.width !== W || this.tmp.height !== H) {
      this.tmp.width = W;
      this.tmp.height = H;
    }
    return this.tmp;
  }

  /** Named pooled offscreen canvas (reentrancy-safe across nest depths). */
  private poolCanvas(name: string, W: number, H: number): HTMLCanvasElement {
    let c = this.tmpPool.get(name);
    if (!c) {
      c = document.createElement("canvas");
      this.tmpPool.set(name, c);
    }
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    return c;
  }

  /**
   * Chroma key: removes pixels near the key color (CbCr distance), with
   * edge feathering and green spill suppression. Runs on the layer's own
   * offscreen canvas before compositing.
   */
  private chromaKeyPass(
    fx: EffectInstance,
    tctx: CanvasRenderingContext2D,
    W: number,
    H: number,
  ): void {
    const p = fx.params;
    const kr = p.keyR ?? 0;
    const kg = p.keyG ?? 177;
    const kb = p.keyB ?? 64;
    const tol = (p.tolerance ?? 28) / 100;
    const feather = Math.max(0.02, (p.feather ?? 30) / 100);
    const spillAmt = (p.spill ?? 55) / 100;
    const kCb = 128 - 0.168736 * kr - 0.331264 * kg + 0.5 * kb;
    const kCr = 128 + 0.5 * kr - 0.418688 * kg - 0.081312 * kb;
    let img: ImageData;
    try {
      img = tctx.getImageData(0, 0, W, H);
    } catch {
      return;
    }
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const dist =
        Math.sqrt((cb - kCb) * (cb - kCb) + (cr - kCr) * (cr - kCr)) / 200;
      let a = (dist - tol) / feather;
      a = a <= 0 ? 0 : a >= 1 ? 1 : a * a * (3 - 2 * a);
      // Spill suppression: pull green toward max(r, b) on kept pixels.
      const mx = r > b ? r : b;
      if (g > mx && spillAmt > 0) {
        const ng = g - spillAmt * (1 - a) * (g - mx);
        d[i + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
      }
      d[i + 3] = Math.round(a * d[i + 3]);
    }
    tctx.putImageData(img, 0, 0);
  }

  /**
   * Rasterize a clip mask to an offscreen canvas (half resolution, feathered).
   * White = masked region. Returns null when the mask id is unknown.
   */
  private buildMaskCanvas(
    clip: Clip,
    maskId: string,
    localT: number,
    W: number,
    H: number,
  ): HTMLCanvasElement | null {
    const m = clip.masks.find((x) => x.id === maskId);
    if (!m) return null;
    const rm = evalMask(m, localT);
    if (rm.opacity <= 0) return null;
    const mw = Math.max(2, Math.round(W / 2));
    const mh = Math.max(2, Math.round(H / 2));
    const c = this.poolCanvas("mask", mw, mh);
    const x = c.getContext("2d");
    if (!x) return null;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = "source-over";
    x.globalAlpha = 1;
    x.filter = "none";
    x.fillStyle = "#000";
    x.fillRect(0, 0, mw, mh);
    x.save();
    x.translate((rm.posX / 100) * mw, (rm.posY / 100) * mh);
    x.rotate((rm.rotation * Math.PI) / 180);
    const w = (rm.size / 100) * mw;
    const h = w / rm.aspect;
    const featherPx = (rm.feather / 1080) * mh;
    x.filter = featherPx > 0.25 ? `blur(${featherPx.toFixed(1)}px)` : "none";
    x.fillStyle = "#fff";
    x.beginPath();
    if (rm.shape === "ellipse") {
      x.ellipse(0, 0, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
    } else {
      x.rect(-w / 2, -h / 2, w, h);
    }
    x.fill();
    x.restore();
    x.filter = "none";
    if (rm.invert) {
      x.globalCompositeOperation = "difference";
      x.fillStyle = "#fff";
      x.fillRect(0, 0, mw, mh);
      x.globalCompositeOperation = "source-over";
    }
    if (rm.opacity < 100) {
      x.globalCompositeOperation = "destination-in";
      x.globalAlpha = rm.opacity / 100;
      x.fillStyle = "#fff";
      x.fillRect(0, 0, mw, mh);
      x.globalAlpha = 1;
      x.globalCompositeOperation = "source-over";
    }
    return c;
  }

  /** Apply ONE effect to a full-frame canvas (used by the composite pipeline). */
  private applySingleEffect(
    fx: EffectInstance,
    target: HTMLCanvasElement,
    W: number,
    H: number,
  ): void {
    const tctx = target.getContext("2d");
    if (!tctx) return;
    const p = fx.params;
    switch (fx.type) {
      case "vignette": {
        const amt = Math.max(0, Math.min(1, (p.amount ?? 0) / 100));
        if (amt <= 0) return;
        const g = tctx.createRadialGradient(
          W / 2, H / 2, Math.min(W, H) * 0.35,
          W / 2, H / 2, Math.max(W, H) * 0.75,
        );
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, `rgba(0,0,0,${(amt * 0.85).toFixed(3)})`);
        tctx.save();
        tctx.fillStyle = g;
        tctx.fillRect(0, 0, W, H);
        tctx.restore();
        return;
      }
      case "mirror": {
        const copy = this.poolCanvas("fxcopy", W, H);
        const cctx = copy.getContext("2d");
        if (!cctx) return;
        cctx.clearRect(0, 0, W, H);
        cctx.drawImage(target, 0, 0);
        tctx.save();
        tctx.clearRect(0, 0, W, H);
        tctx.translate(W / 2, H / 2);
        if (p.horizontal) tctx.scale(-1, 1);
        if (p.vertical) tctx.scale(1, -1);
        tctx.drawImage(copy, -W / 2, -H / 2);
        tctx.restore();
        return;
      }
      case "chroma":
        this.chromaKeyPass(fx, tctx, W, H);
        return;
      case "color-wheels":
        this.colorWheelsPass(fx, tctx, W, H);
        return;
      case "rgb-curves":
        this.rgbCurvesPass(fx, tctx, W, H);
        return;
      default:
        break;
    }
    const f = this.buildFilterForEffect(fx);
    if (!f) return;
    const copy = this.poolCanvas("fxcopy", W, H);
    const cctx = copy.getContext("2d");
    if (!cctx) return;
    cctx.clearRect(0, 0, W, H);
    cctx.drawImage(target, 0, 0);
    tctx.save();
    tctx.clearRect(0, 0, W, H);
    tctx.filter = f;
    tctx.drawImage(copy, 0, 0);
    tctx.restore();
  }

  /** 3-way color wheels pixel pass. */
  private colorWheelsPass(
    fx: EffectInstance,
    tctx: CanvasRenderingContext2D,
    W: number,
    H: number,
  ): void {
    const p = fx.params;
    const wp: WheelsParams = {
      shHue: p.shHue ?? 200,
      shSat: p.shSat ?? 0,
      shLuma: p.shLuma ?? 0,
      midHue: p.midHue ?? 200,
      midSat: p.midSat ?? 0,
      midLuma: p.midLuma ?? 0,
      hiHue: p.hiHue ?? 200,
      hiSat: p.hiSat ?? 0,
      hiLuma: p.hiLuma ?? 0,
    };
    let img: ImageData;
    try {
      img = tctx.getImageData(0, 0, W, H);
    } catch {
      return;
    }
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const [r, g, b] = applyColorWheelsPx(d[i], d[i + 1], d[i + 2], wp);
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
    tctx.putImageData(img, 0, 0);
  }

  /** RGB curves pixel pass. */
  private rgbCurvesPass(
    fx: EffectInstance,
    tctx: CanvasRenderingContext2D,
    W: number,
    H: number,
  ): void {
    const c = fx.curves;
    const diag: [number, number][] = [
      [0, 0],
      [1, 1],
    ];
    const mLut = buildCurveLut(c?.master ?? diag);
    const rLut = buildCurveLut(c?.r ?? diag);
    const gLut = buildCurveLut(c?.g ?? diag);
    const bLut = buildCurveLut(c?.b ?? diag);
    let img: ImageData;
    try {
      img = tctx.getImageData(0, 0, W, H);
    } catch {
      return;
    }
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const [r, g, b] = applyCurvesPx(d[i], d[i + 1], d[i + 2], mLut, rLut, gLut, bLut);
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
    tctx.putImageData(img, 0, 0);
  }

  /** Push a clip's audioFx into its live Web Audio chain (no-op when unchanged). */
  private syncClipFx(rec: ElemRec, clip: Clip): void {
    if (!rec.fx) return;
    const sig = JSON.stringify(clip.audioFx);
    if (sig === rec.fxSig) return;
    rec.fxSig = sig;
    const { eq, comp, makeup } = rec.fx;
    const fxOf = (t: "eq" | "compressor" | "gate") =>
      clip.audioFx.find((f) => f.type === t && f.enabled);
    const eqFx = fxOf("eq");
    eq[0].gain.value = eqFx?.params.low ?? 0;
    eq[1].gain.value = eqFx?.params.mid ?? 0;
    eq[2].gain.value = eqFx?.params.high ?? 0;
    const compFx = fxOf("compressor");
    comp.threshold.value = compFx?.params.threshold ?? 0;
    comp.knee.value = compFx?.params.knee ?? 12;
    comp.ratio.value = compFx?.params.ratio ?? 1;
    try {
      comp.attack.value = compFx?.params.attack ?? 0.01;
      comp.release.value = compFx?.params.release ?? 0.25;
    } catch {
      /* ignore */
    }
    makeup.gain.value = dbToGain(compFx?.params.makeup ?? 0);
  }

  /** Push a bus's audioFx into its live Web Audio chain (no-op when unchanged). */
  private syncBusFx(bus: BusId, mixer: MixerState): void {
    if (!this.audio) return;
    const list = mixer.busFx[bus] ?? [];
    const sig = JSON.stringify(list);
    if (sig === this.audio.busFxSig[bus]) return;
    this.audio.busFxSig[bus] = sig;
    const { eq, comp, makeup } = this.audio.busFx[bus];
    const fxOf = (t: "eq" | "compressor" | "gate") =>
      list.find((f) => f.type === t && f.enabled);
    const eqFx = fxOf("eq");
    eq[0].gain.value = eqFx?.params.low ?? 0;
    eq[1].gain.value = eqFx?.params.mid ?? 0;
    eq[2].gain.value = eqFx?.params.high ?? 0;
    const compFx = fxOf("compressor");
    comp.threshold.value = compFx?.params.threshold ?? 0;
    comp.knee.value = compFx?.params.knee ?? 12;
    comp.ratio.value = compFx?.params.ratio ?? 1;
    try {
      comp.attack.value = compFx?.params.attack ?? 0.01;
      comp.release.value = compFx?.params.release ?? 0.25;
    } catch {
      /* ignore */
    }
    makeup.gain.value = dbToGain(compFx?.params.makeup ?? 0);
  }
  /** Apply active adjustment layers to the composite (bottom track first). */
  private applyAdjustmentLayers(t: number, items: ResolvedClip[], env: RenderEnv): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const adjs = items.filter(
      (it) =>
        it.clip.kind === "adjustment" &&
        isVideoTrack(it.clip.track) &&
        env.trackVis[it.clip.track].visible &&
        t >= it.start &&
        t < it.end,
    );
    adjs.sort(
      (a, b) =>
        VIDEO_TRACKS.indexOf(b.clip.track) - VIDEO_TRACKS.indexOf(a.clip.track),
    );
    for (const it of adjs) {
      const localT = Math.max(0, t - it.start);
      for (const e of it.clip.effects) this.applyFullFrameEffect(e, it.clip, localT, W, H);
    }
  }

  /** Apply one effect to the whole program-monitor frame. */
  private applyFullFrameEffect(
    e: EffectInstance,
    clip: Clip,
    localT: number,
    W: number,
    H: number,
  ): void {
    const { ctx } = this;
    if (e.type === "chroma") return; // meaningless on a composite
    const mref =
      e.mask && clip.masks.some((m) => m.id === e.mask!.maskId) ? e.mask! : null;
    if (
      e.type === "vignette" ||
      e.type === "mirror" ||
      e.type === "color-wheels" ||
      e.type === "rgb-curves" ||
      mref
    ) {
      // Draw-pass effect (optionally masked) via a temp canvas.
      const tc = this.poolCanvas("adjfx", W, H);
      const tctx = tc.getContext("2d");
      if (!tctx) return;
      tctx.clearRect(0, 0, W, H);
      tctx.drawImage(this.canvas, 0, 0);
      this.applySingleEffect(e, tc, W, H);
      if (mref) {
        const mc = this.buildMaskCanvas(clip, mref.maskId, localT, W, H);
        if (mc) {
          // Composite the masked effect over the untouched composite frame:
          // pixels outside the mask must keep the original frame.
          const m = this.poolCanvas("adjm", W, H);
          const mctx = m.getContext("2d");
          if (!mctx) return;
          mctx.clearRect(0, 0, W, H);
          mctx.drawImage(tc, 0, 0);
          mctx.globalCompositeOperation =
            mref.mode === "inside" ? "destination-in" : "destination-out";
          mctx.drawImage(mc, 0, 0, W, H);
          mctx.globalCompositeOperation = "source-over";
          ctx.drawImage(m, 0, 0);
          return;
        }
      }
      ctx.save();
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(tc, 0, 0);
      ctx.restore();
      return;
    }
    const f = this.buildFilterForEffect(e);
    if (!f) return;
    const tc = this.tempCanvas(W, H);
    const tctx = tc.getContext("2d");
    if (!tctx) return;
    tctx.clearRect(0, 0, W, H);
    tctx.drawImage(this.canvas, 0, 0);
    ctx.save();
    ctx.filter = f;
    ctx.drawImage(tc, 0, 0);
    ctx.restore();
  }

  /** Red "media offline" card for clips whose file isn't linked. */
  private drawOffline(item: ResolvedClip, op: number): void {
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, op));
    ctx.fillStyle = "#3f1d24";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fda4af";
    ctx.font = `600 ${Math.max(14, H * 0.045)}px ${FONT_STACK_FALLBACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`Media offline — ${item.clip.name}`, W / 2, H / 2);
    ctx.restore();
  }

  private drawTextClip(
    item: ResolvedClip,
    t: number,
    op: number,
    xPct: number,
    yPct: number,
    scalePct: number,
  ): void {
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    const td = item.clip.text;
    if (!td) return;
    const text = td.text.trim();
    if (!text) return;
    const localT = Math.max(0, t - item.start);
    const dur = Math.max(0.05, item.end - item.start);

    let op2 = op;
    if (td.fadeIn > 0) op2 *= Math.min(1, localT / td.fadeIn);
    if (td.fadeOut > 0) op2 *= Math.min(1, Math.max(0, (dur - localT) / td.fadeOut));
    let slideX = 0;
    let slideY = 0;
    let sizeBoost = 0;
    let visibleText = text;
    if (td.anim === "slide-in") {
      const p = Math.min(1, localT / 0.6);
      const ease = 1 - Math.pow(1 - p, 3);
      slideX = -(1 - ease) * W * 0.3;
      op2 *= Math.min(1, p * 1.5);
    } else if (td.anim === "fade-up") {
      const p = Math.min(1, localT / 0.7);
      const ease = 1 - Math.pow(1 - p, 3);
      slideY = (1 - ease) * H * 0.07;
      op2 *= Math.min(1, p * 1.4);
    } else if (td.anim === "typewriter") {
      // Reveal characters progressively over the first ~75% of the clip.
      const typeDur = Math.min(dur * 0.75, Math.max(0.8, text.length * 0.055));
      const n = Math.floor(Math.min(1, localT / typeDur) * text.length);
      visibleText = text.slice(0, n);
    } else if (td.anim === "cinematic") {
      // Slow zoom-drift with soft in/out fades — title-card feel.
      const p = Math.min(1, localT / dur);
      sizeBoost = p * 0.08;
      op2 *= Math.min(1, localT / (dur * 0.18)) * Math.min(1, Math.max(0, (dur - localT) / (dur * 0.22)));
    } else if (td.anim === "pop") {
      const p = Math.min(1, localT / 0.45);
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const back = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
      sizeBoost = (0.55 + 0.45 * back) - 1;
      op2 *= Math.min(1, p * 2);
    } else if (td.anim === "fade" && td.fadeIn <= 0 && td.fadeOut <= 0) {
      op2 *= Math.min(1, localT / 0.4) * Math.min(1, Math.max(0, (dur - localT) / 0.4));
    }
    if (op2 <= 0.003) return;

    const pxScale = (H / 720) * (scalePct / 100);
    let size = Math.max(8, td.size * pxScale * (1 + sizeBoost));
    const lines = visibleText.split("\n");
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, op2));
    ctx.textBaseline = "middle";
    const setFont = (s: number) => {
      ctx.font = `700 ${s}px ${td.font || FONT_STACK_FALLBACK}`;
    };
    setFont(size);
    ctx.textAlign = td.align;
    // Shrink to fit.
    let widest = 0;
    for (const ln of lines) widest = Math.max(widest, ctx.measureText(ln).width);
    while (widest > W * 0.92 && size > 8) {
      size -= 2;
      setFont(size);
      widest = 0;
      for (const ln of lines) widest = Math.max(widest, ctx.measureText(ln).width);
    }
    const lineH = size * 1.28;
    const blockH = lineH * lines.length;
    const cx = (W * xPct) / 100 + slideX;
    const cy = (H * yPct) / 100 + slideY;
    let tx = cx;
    if (td.align === "left") tx = cx - widest / 2;
    if (td.align === "right") tx = cx + widest / 2;

    if (td.bgEnabled) {
      const pad = size * 0.35;
      ctx.fillStyle = td.bg;
      const bx = td.align === "center" ? cx - widest / 2 - pad : tx - (td.align === "left" ? pad : widest + pad);
      const bw = widest + pad * 2;
      const bh = blockH + pad * 1.4;
      ctx.beginPath();
      const r = Math.min(12 * pxScale, bh / 2);
      const by = cy - bh / 2;
      if (typeof ctx.roundRect === "function") ctx.roundRect(bx, by, bw, bh, r);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();
    }

    ctx.lineWidth = Math.max(1.5, size / 14);
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    lines.forEach((ln, i) => {
      const ly = cy - blockH / 2 + lineH * (i + 0.5);
      ctx.strokeText(ln, tx, ly);
      ctx.fillStyle = td.color;
      ctx.fillText(ln, tx, ly);
    });
    ctx.restore();
  }

  /**
   * Faint diagonal repeating "ClipMint preview" watermark + per-page-load
   * session tag. Preview ONLY (see watermarkPreview flag) — an anti-rip
   * deterrent that stays subtle: white at alpha 0.08, small text, so it
   * never meaningfully degrades the editing experience.
   */
  private drawPreviewWatermark(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
  ): void {
    const text = `ClipMint preview · ${this.previewTag}`;
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = "#ffffff";
    const fontSize = Math.max(12, Math.round(Math.min(W, H) / 28));
    ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Diagonal tile grid covering the whole frame.
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-Math.PI / 9); // ≈ -20°
    const stepX = Math.max(80, ctx.measureText(text).width * 1.6);
    const stepY = Math.max(24, fontSize * 4);
    const diag = Math.sqrt(W * W + H * H);
    for (let y = -diag / 2; y <= diag / 2; y += stepY) {
      for (let x = -diag / 2; x <= diag / 2; x += stepX) {
        ctx.fillText(text, x, y);
      }
    }
    ctx.restore();
  }

  private drawCaptions(
    t: number,
    captions: TextOverlay[],
    W: number,
    H: number,
  ): void {
    const { ctx } = this;
    const scale = H / 720;
    for (const o of captions) {
      if (t < o.start || t >= o.end) continue;
      const text = o.text.trim();
      if (!text) continue;
      let size = Math.max(10, o.size * scale);
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const setFont = (s: number) => {
        ctx.font = `700 ${s}px system-ui, -apple-system, sans-serif`;
      };
      setFont(size);
      while (ctx.measureText(text).width > W * 0.9 && size > 10) {
        size -= 2;
        setFont(size);
      }
      const x = W / 2;
      const y =
        o.position === "top" ? H * 0.12 : o.position === "center" ? H * 0.5 : H * 0.86;
      ctx.lineWidth = Math.max(2, size / 12);
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.strokeText(text, x, y);
      ctx.fillStyle = o.color;
      ctx.fillText(text, x, y);
      ctx.restore();
    }
  }

  /* ---------------- audio update ---------------- */

  private updateAudio(
    t: number,
    env: RenderEnv,
    activeItems: Map<string, { item: ResolvedClip; volScale: number }>,
  ): void {
    if (!this.audio) return;
    const now = this.audio.ctx.currentTime;
    const wall = performance.now();
    const gateDt = Math.min(0.1, Math.max(0.001, (wall - this.lastGateWallT) / 1000));
    this.lastGateWallT = wall;
    const soloActive = BUS_IDS.some((b) => env.mixer.buses[b].solo);
    for (const b of BUS_IDS) {
      const bs = env.mixer.buses[b];
      const audible = !bs.muted && (!soloActive || bs.solo);
      const target = audible ? (bs.volume / 100) * (env.mixer.master / 100) : 0;
      if (Math.abs(target - this.lastBusGain[b]) > 0.0005) {
        this.audio.buses[b].gain.setTargetAtTime(target, now, 0.03);
        this.lastBusGain[b] = target;
      }
      this.syncBusFx(b, env.mixer);
    }
    // Master limiter ceiling.
    const limT = env.mixer.limiter.enabled ? env.mixer.limiter.threshold : 0;
    if (Math.abs(this.audio.limiter.threshold.value - limT) > 0.01) {
      this.audio.limiter.threshold.setTargetAtTime(limT, now, 0.05);
    }

    // Auto-ducking: music sources duck while any dialogue source is active.
    const duck = env.mixer.ducking;
    const roleOf = (clip: Clip): "none" | "dialogue" | "music" => {
      if (clip.duckRole !== "none") return clip.duckRole;
      return env.mixer.busRole[busForTrack(clip.track)] ?? "none";
    };
    let dialogueActive = false;
    if (duck.enabled) {
      for (const { item } of activeItems.values()) {
        if (roleOf(item.clip) !== "dialogue") continue;
        const bs = env.mixer.buses[busForTrack(item.clip.track)];
        if (!bs.muted && (!soloActive || bs.solo)) {
          dialogueActive = true;
          break;
        }
      }
    }
    const duckTarget = dialogueActive ? dbToGain(-Math.max(0, duck.amountDb)) : 1;

    for (const [key, rec] of this.videos) {
      if (!rec.clipGain) continue;
      const entry = activeItems.get(key);
      let target = 0;
      let clipDuck = 1;
      if (entry) {
        const { item, volScale } = entry;
        const localT = Math.max(0, t - item.start);
        const dur = Math.max(0.05, item.end - item.start);
        let envF = 1;
        if (item.clip.fadeIn > 0) envF *= Math.min(1, localT / item.clip.fadeIn);
        if (item.clip.fadeOut > 0)
          envF *= Math.min(1, Math.max(0, (dur - localT) / item.clip.fadeOut));
        target =
          (evalKfs(item.clip.volKfs, item.clip.volume, localT) / 100) * envF * volScale;
        this.syncClipFx(rec, item.clip);
        if (duck.enabled && item.clip.duckRole === "music") clipDuck = duckTarget;
      }
      rec.clipGain.gain.setTargetAtTime(
        Math.max(0, Math.min(2, target)),
        now,
        0.03,
      );
      if (rec.fx) {
        rec.fx.duck.gain.setTargetAtTime(
          clipDuck,
          now,
          clipDuck < 1 ? Math.max(0.01, duck.attack) : Math.max(0.01, duck.release),
        );
      }
      // Live noise gate: envelope-follow the clip's post-FX signal.
      const gateFx = entry
        ? entry.item.clip.audioFx.find((f) => f.type === "gate" && f.enabled)
        : undefined;
      if (rec.fx && rec.gateAn) {
        if (gateFx) {
          rec.gateEnv = this.gateStep(
            rec.gateAn,
            rec.fx.gate,
            rec.gateEnv,
            gateFx.params.threshold ?? -45,
            gateFx.params.attack ?? 0.005,
            gateFx.params.release ?? 0.2,
            gateDt,
            now,
          );
        } else if (rec.gateEnv < 0.999) {
          rec.gateEnv = 1;
          rec.fx.gate.gain.setTargetAtTime(1, now, 0.02);
        }
      }
    }
    // Bus-level ducking.
    for (const b of BUS_IDS) {
      const isMusic = env.mixer.busRole[b] === "music";
      const bt = duck.enabled && isMusic && dialogueActive ? duckTarget : 1;
      this.audio.duckB[b].gain.setTargetAtTime(
        bt,
        now,
        bt < 1 ? Math.max(0.01, duck.attack) : Math.max(0.01, duck.release),
      );
    }
    // Live bus noise gates: envelope-follow each bus's post-FX mix.
    for (const b of BUS_IDS) {
      const gfx = this.audio.busFx[b];
      const gateFx = (env.mixer.busFx[b] ?? []).find((f) => f.type === "gate" && f.enabled);
      if (gateFx) {
        this.audio.busGateEnv[b] = this.gateStep(
          gfx.gateAn,
          gfx.gate,
          this.audio.busGateEnv[b],
          gateFx.params.threshold ?? -45,
          gateFx.params.attack ?? 0.005,
          gateFx.params.release ?? 0.2,
          gateDt,
          now,
        );
      } else if (this.audio.busGateEnv[b] < 0.999) {
        this.audio.busGateEnv[b] = 1;
        gfx.gate.gain.setTargetAtTime(1, now, 0.02);
      }
    }
  }

  /**
   * One envelope-follower step for a live noise gate: measure RMS from the
   * analyser tap, compare against the threshold, and ease the gate gain
   * toward open (1) or closed (0) with the given attack/release.
   */
  private gateStep(
    an: AnalyserNode,
    gain: GainNode,
    env: number,
    thresholdDb: number,
    attack: number,
    release: number,
    dt: number,
    now: number,
  ): number {
    const n = an.fftSize;
    if (!this.gateBuf || this.gateBuf.length !== n)
      this.gateBuf = new Float32Array(new ArrayBuffer(n * 4));
    an.getFloatTimeDomainData(this.gateBuf);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = this.gateBuf[i];
      sum += v * v;
    }
    const rms = Math.sqrt(sum / n);
    const target = rms >= dbToGain(thresholdDb) ? 1 : 0;
    const tau = Math.max(1e-4, target > env ? attack : release);
    const next = env + (target - env) * (1 - Math.exp(-dt / tau));
    gain.gain.setTargetAtTime(next, now, Math.max(1e-3, tau / 4));
    return next;
  }

  private pruneElements(items: ResolvedClip[], sequences: Sequence[]): void {
    const live = new Set(items.map((it) => it.clip.id));
    for (const s of sequences) for (const c of s.clips) live.add(c.id);
    for (const [id, rec] of this.videos) {
      const leaf = id.includes(">") ? id.slice(id.lastIndexOf(">") + 1) : id;
      if (live.has(leaf)) continue;
      try {
        rec.el.pause();
        if (rec.clipGain) rec.clipGain.disconnect();
        rec.el.removeAttribute("src");
        rec.el.load();
      } catch {
        /* ignore */
      }
      this.videos.delete(id);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.setPlaying(false);
    for (const [, rec] of this.videos) {
      try {
        rec.el.pause();
        rec.el.removeAttribute("src");
        rec.el.load();
      } catch {
        /* ignore */
      }
    }
    this.videos.clear();
    this.images.clear();
    this.tmpPool.clear();
    this.tmp = null;
    this.disconnectExportDest();
    if (this.audio) {
      void this.audio.ctx.close().catch(() => undefined);
      this.audio = null;
    }
  }
}

/** Factory for a new timeline clip from an asset. */
export function makeClipForAsset(
  asset: Asset,
  track: TrackId,
  start: number,
  makeId: (p: string) => string,
): import("./types").Clip {
  const kind =
    asset.kind === "video" ? "video" : asset.kind === "audio" ? "audio" : "image";
  const isImage = kind === "image";
  // Upper video tracks default to a PiP-ish transform so layering is visible.
  const pip = track === "V2" || track === "V3";
  return {
    id: makeId("clip"),
    kind,
    assetId: asset.id,
    name: asset.name,
    track,
    start: Math.max(0, start),
    in: 0,
    out: isImage ? 5 : asset.duration,
    volume: 100,
    volKfs: [],
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    speedKfs: [],
    posX: pip ? 76 : 50,
    posY: pip ? 24 : 50,
    scale: pip ? 38 : 100,
    rotation: 0,
    opacity: 100,
    kfs: {},
    cropL: 0,
    cropR: 0,
    cropT: 0,
    cropB: 0,
    effects: [],
    masks: [],
    audioFx: [],
    duckRole: "none",
  };
}

export function makeTextClip(
  track: TrackId,
  start: number,
  makeId: (p: string) => string,
): import("./types").Clip {
  return {
    id: makeId("clip"),
    kind: "text",
    assetId: null,
    name: "Text",
    track,
    start: Math.max(0, start),
    in: 0,
    out: 4,
    volume: 0,
    volKfs: [],
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    speedKfs: [],
    posX: 50,
    posY: 82,
    scale: 100,
    rotation: 0,
    opacity: 100,
    kfs: {},
    cropL: 0,
    cropR: 0,
    cropT: 0,
    cropB: 0,
    effects: [],
    masks: [],
    audioFx: [],
    duckRole: "none",
    text: {
      text: "Your title",
      font: "Inter, system-ui, sans-serif",
      size: 64,
      color: "#ffffff",
      bgEnabled: false,
      bg: "rgba(0,0,0,0.55)",
      align: "center",
      fadeIn: 0.4,
      fadeOut: 0.4,
      anim: "fade",
    },
  };
}

export function makeAdjustmentClip(
  track: TrackId,
  start: number,
  makeId: (p: string) => string,
  duration = 5,
): import("./types").Clip {
  return {
    id: makeId("clip"),
    kind: "adjustment",
    assetId: null,
    name: "Adjustment Layer",
    track,
    start: Math.max(0, start),
    in: 0,
    out: duration,
    volume: 0,
    volKfs: [],
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    speedKfs: [],
    posX: 50,
    posY: 50,
    scale: 100,
    rotation: 0,
    opacity: 100,
    kfs: {},
    cropL: 0,
    cropR: 0,
    cropT: 0,
    cropB: 0,
    effects: [],
    masks: [],
    audioFx: [],
    duckRole: "none",
  };
}

export { clipEnd };
