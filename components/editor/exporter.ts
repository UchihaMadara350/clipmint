/**
 * Offline MP4 (H.264 + AAC) export via WebCodecs + mp4-muxer.
 *
 * Renders the timeline frame-by-frame on an offscreen canvas (exact seeks,
 * so time-remapped clips are frame-accurate), encodes video with
 * VideoEncoder (H.264) and a separately rendered audio mix with
 * AudioEncoder (AAC), then muxes to MP4. Browser-only.
 */
import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import { encodeWav } from "../../lib/tools";
import { VideoEngine, type RenderEnv } from "./engine";
import type {
  Clip,
  ClipTransition,
  Marker,
  MixerState,
  TextOverlay,
  TrackId,
  TrackVis,
  Asset,
} from "./types";
import {
  BUS_IDS,
  busForTrack,
  clipEnd,
  evalKfs,
  flattenTimeline,
  isVideoTrack,
  resolveClips,
  sourceTimeAt,
  speedAt,
  totalDuration,
} from "./types";
import type { AudioFxInstance, BusId, Sequence } from "./types";
import {
  buildDuckGainCurve,
  dbToGain,
  gateCurveFromSamples,
  gateEnvelopeFromEnergy,
  trackAudibleInExport,
  type DialogueRange,
} from "./audio";
import {
  TARGET_LOUDNESS_LUFS,
  applyGainDb,
  gainForTarget,
  measureIntegratedLoudness,
} from "./loudness";

export interface ExportInputs {
  clips: Clip[];
  assets: Asset[];
  captions: TextOverlay[];
  transitions: ClipTransition[];
  trackVis: TrackVis;
  mixer: MixerState;
  sequences: Sequence[];
}

export interface Mp4Options {
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBitrate: number;
  onProgress: (p: number) => void;
  signal?: AbortSignal;
  /**
   * When true, the rendered audio mix is measured (approximate integrated
   * LUFS — see loudness.ts) and its gain adjusted toward -14 LUFS before
   * encoding. Default off.
   */
  normalizeLoudness?: boolean;
}

export function webCodecsAvailable(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return (
    typeof w.VideoEncoder !== "undefined" &&
    typeof w.AudioEncoder !== "undefined" &&
    typeof w.VideoFrame !== "undefined" &&
    typeof w.AudioData !== "undefined"
  );
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Export cancelled.", "AbortError");
}

/** Offline 3-band EQ helper. */
function offlineEq(
  off: OfflineAudioContext,
  fx: AudioFxInstance | undefined,
): BiquadFilterNode[] {
  return [200, 1000, 6000].map((freq, i) => {
    const flt = off.createBiquadFilter();
    flt.type = i === 0 ? "lowshelf" : i === 2 ? "highshelf" : "peaking";
    flt.frequency.value = freq;
    flt.gain.value =
      fx == null ? 0 : (i === 0 ? fx.params.low : i === 1 ? fx.params.mid : fx.params.high) ?? 0;
    return flt;
  });
}

/** Offline compressor + makeup helper. */
function offlineComp(
  off: OfflineAudioContext,
  fx: AudioFxInstance | undefined,
): { comp: DynamicsCompressorNode; makeup: GainNode } {
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = fx?.params.threshold ?? 0;
  comp.knee.value = fx?.params.knee ?? 12;
  comp.ratio.value = fx?.params.ratio ?? 1;
  comp.attack.value = fx?.params.attack ?? 0.01;
  comp.release.value = fx?.params.release ?? 0.25;
  const makeup = off.createGain();
  makeup.gain.value = dbToGain(fx?.params.makeup ?? 0);
  return { comp, makeup };
}

/**
 * Render the full audio mix offline: nested sequences, per-clip and per-bus
 * EQ/compressor/gate, auto-ducking, volume curves, fades and speed ramps.
 */
async function renderAudioMix(
  inputs: ExportInputs,
  duration: number,
  sampleRate: number,
): Promise<AudioBuffer> {
  const { clips, assets, mixer, trackVis, sequences } = inputs;
  const frameCount = Math.max(1, Math.ceil(duration * sampleRate));
  const off = new OfflineAudioContext(2, frameCount, sampleRate);

  // Flatten nested sequences (volume scaled through nest parents).
  const flat = flattenTimeline(clips, sequences ?? []);
  const audibleFlat = flat.filter(({ clip: c }) => {
    if (c.kind !== "video" && c.kind !== "audio") return false;
    if (!isVideoTrack(c.track) && c.track !== "A1" && c.track !== "A2") return false;
    return true;
  });

  const roleOf = (c: Clip): "none" | "dialogue" | "music" => {
    if (c.duckRole !== "none") return c.duckRole;
    return mixer.busRole[busForTrack(c.track)] ?? "none";
  };
  const dialogue: DialogueRange[] = audibleFlat
    .filter(({ clip: c }) => roleOf(c) === "dialogue")
    .map(({ clip: c }) => ({ start: c.start, end: clipEnd(c) }));
  const duck = mixer.ducking;

  const soloActive = BUS_IDS.some((b) => mixer.buses[b].solo);

  // Master: master gain -> limiter -> destination.
  const master = off.createGain();
  master.gain.value = mixer.master / 100;
  const limiter = off.createDynamicsCompressor();
  limiter.threshold.value = mixer.limiter.enabled ? mixer.limiter.threshold : 0;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  master.connect(limiter);
  limiter.connect(off.destination);

  // Per-bus chain: bus gain -> duck -> EQ -> compressor -> makeup -> gate -> master.
  const busHeads = new Map<BusId, GainNode>();
  const busGates = new Map<BusId, GainNode>();
  for (const b of BUS_IDS) {
    const bs = mixer.buses[b];
    const audible = !bs.muted && (!soloActive || bs.solo);
    const g = off.createGain();
    g.gain.value = audible ? bs.volume / 100 : 0;
    const duckG = off.createGain();
    if (duck.enabled && mixer.busRole[b] === "music" && dialogue.length > 0) {
      const curve = buildDuckGainCurve(
        dialogue, duck.amountDb, duck.attack, duck.release, duration, sampleRate, 0,
      );
      duckG.gain.setValueCurveAtTime(curve, 0, duration);
    }
    const bfx = mixer.busFx[b] ?? [];
    const eq = offlineEq(off, bfx.find((f) => f.type === "eq" && f.enabled));
    const { comp, makeup } = offlineComp(off, bfx.find((f) => f.type === "compressor" && f.enabled));
    const gateG = off.createGain();
    g.connect(duckG);
    duckG.connect(eq[0]);
    eq[0].connect(eq[1]);
    eq[1].connect(eq[2]);
    eq[2].connect(comp);
    comp.connect(makeup);
    makeup.connect(gateG);
    gateG.connect(master);
    busHeads.set(b, g);
    busGates.set(b, gateG);
  }

  // Decode every audible asset once.
  const decoded = new Map<string, AudioBuffer>();
  const assetById = new Map(assets.map((a) => [a.id, a]));
  for (const { clip: c } of audibleFlat) {
    const a = c.assetId ? assetById.get(c.assetId) : undefined;
    if (!a || a.missing || !a.url || decoded.has(a.id)) continue;
    try {
      const res = await fetch(a.url);
      const ab = await res.arrayBuffer();
      const buf = await off.decodeAudioData(ab);
      decoded.set(a.id, buf);
    } catch {
      /* asset has no decodable audio — skip */
    }
  }

  // Offline bus noise gates: synthesize each bus's 10Hz energy envelope from
  // its clips (decoded samples x clip gain x duck x bus volume), then smooth
  // with the gate's attack/release. Approximation of the live post-FX tap.
  for (const b of BUS_IDS) {
    const bfx = mixer.busFx[b] ?? [];
    const gateFx = bfx.find((f) => f.type === "gate" && f.enabled);
    if (!gateFx) continue;
    const gateG = busGates.get(b);
    if (!gateG) continue;
    const HZ = 10;
    const N = Math.max(2, Math.ceil(duration * HZ));
    const energy = new Float32Array(N);
    const bs = mixer.buses[b];
    const busVol = (!bs.muted && (!soloActive || bs.solo) ? bs.volume / 100 : 0);
    const busDucked = duck.enabled && mixer.busRole[b] === "music" && dialogue.length > 0;
    const duckLin = busDucked ? dbToGain(-Math.max(0, duck.amountDb)) : 1;
    for (const { clip: c, volScale } of audibleFlat) {
      if (busForTrack(c.track) !== b) continue;
      const buf = c.assetId ? decoded.get(c.assetId) : undefined;
      if (!buf) continue;
      const ch = buf.getChannelData(0);
      const sr = buf.sampleRate;
      const T = Math.max(0.05, clipEnd(c) - c.start);
      const avgSpeed = Math.max(0.05, speedAt(c, T / 2));
      const srcOff = Math.min(c.in, Math.max(0, buf.duration - 0.05));
      const clipDuck = duck.enabled && c.duckRole === "music" && dialogue.length > 0
        ? dbToGain(-Math.max(0, duck.amountDb))
        : 1;
      for (let i = 0; i < N; i++) {
        const tAbs = (i / (N - 1)) * duration;
        const lt = tAbs - c.start;
        if (lt < 0 || lt >= T) continue;
        const sIdx = Math.floor((srcOff + lt * avgSpeed) * sr);
        if (sIdx < 0 || sIdx >= ch.length) continue;
        let envF = 1;
        if (c.fadeIn > 0) envF *= Math.min(1, lt / c.fadeIn);
        if (c.fadeOut > 0) envF *= Math.min(1, Math.max(0, (T - lt) / c.fadeOut));
        const cg =
          Math.max(0, Math.min(2, (evalKfs(c.volKfs, c.volume, lt) / 100) * envF)) * volScale;
        const v = ch[sIdx] * cg * clipDuck * duckLin * busVol;
        energy[i] += v * v;
      }
    }
    const curve = gateEnvelopeFromEnergy(
      energy,
      gateFx.params.threshold ?? -45,
      gateFx.params.attack ?? 0.005,
      gateFx.params.release ?? 0.2,
      HZ,
    );
    gateG.gain.setValueCurveAtTime(curve, 0, duration);
  }

  for (const { clip: c, volScale } of audibleFlat) {
    const buf = c.assetId ? decoded.get(c.assetId) : undefined;
    if (!buf) continue;
    const T = Math.max(0.05, clipEnd(c) - c.start);
    const src = off.createBufferSource();
    src.buffer = buf;
    // Time-remap: playback-rate curve sampled at 10Hz over the clip.
    const N = Math.max(2, Math.ceil(T * 10));
    const rateCurve = new Float32Array(N);
    for (let i = 0; i < N; i++) rateCurve[i] = speedAt(c, (i / (N - 1)) * T);
    src.playbackRate.setValueCurveAtTime(rateCurve, 0, T);

    // Per-clip FX: EQ -> compressor -> makeup -> duck -> volume -> gate.
    const cfx = c.audioFx ?? [];
    const eq = offlineEq(off, cfx.find((f) => f.type === "eq" && f.enabled));
    const { comp, makeup } = offlineComp(off, cfx.find((f) => f.type === "compressor" && f.enabled));
    const duckG = off.createGain();
    if (duck.enabled && c.duckRole === "music" && dialogue.length > 0) {
      const curve = buildDuckGainCurve(
        dialogue, duck.amountDb, duck.attack, duck.release, T, sampleRate, c.start,
      );
      duckG.gain.setValueCurveAtTime(curve, 0, T);
    }
    // Volume curve: keyframed level × fades × nest volume scale, sampled at 10Hz.
    const gainCurve = new Float32Array(N);
    const vis = trackVis[c.track as TrackId];
    const trackAudible = trackAudibleInExport(vis);
    for (let i = 0; i < N; i++) {
      const lt = (i / (N - 1)) * T;
      let envF = 1;
      if (c.fadeIn > 0) envF *= Math.min(1, lt / c.fadeIn);
      if (c.fadeOut > 0) envF *= Math.min(1, Math.max(0, (T - lt) / c.fadeOut));
      gainCurve[i] = trackAudible
        ? Math.max(0, Math.min(2, (evalKfs(c.volKfs, c.volume, lt) / 100) * envF)) * volScale
        : 0;
    }
    const cg = off.createGain();
    cg.gain.setValueCurveAtTime(gainCurve, 0, T);
    // Noise gate from the decoded buffer (approximate under speed ramps).
    const gateG = off.createGain();
    const gateFx = cfx.find((f) => f.type === "gate" && f.enabled);
    if (gateFx) {
      const curve = gateCurveFromSamples(
        buf.getChannelData(0),
        buf.sampleRate,
        gateFx.params.threshold ?? -45,
        gateFx.params.attack ?? 0.005,
        gateFx.params.release ?? 0.2,
      );
      const resampled = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const idx = Math.min(curve.length - 1, Math.floor((i / (N - 1)) * (curve.length - 1)));
        resampled[i] = curve[idx];
      }
      gateG.gain.setValueCurveAtTime(resampled, 0, T);
    }

    const bus = busForTrack(c.track);
    src.connect(eq[0]);
    eq[0].connect(eq[1]);
    eq[1].connect(eq[2]);
    eq[2].connect(comp);
    comp.connect(makeup);
    makeup.connect(duckG);
    duckG.connect(cg);
    cg.connect(gateG);
    gateG.connect(busHeads.get(bus)!);
    try {
      src.start(c.start, Math.min(c.in, Math.max(0, buf.duration - 0.05)));
      src.stop(c.start + T + 0.05);
    } catch {
      /* ignore */
    }
  }

  return off.startRendering();
}

export async function renderMP4(
  inputs: ExportInputs,
  opts: Mp4Options,
): Promise<Blob> {
  if (!webCodecsAvailable()) {
    throw new Error("WebCodecs is not available in this browser. Try Chrome or Edge on desktop.");
  }
  const duration = totalDuration(inputs.clips);
  if (duration <= 0) throw new Error("Nothing to export — the timeline is empty.");

  const canvas = document.createElement("canvas");
  canvas.width = opts.width;
  canvas.height = opts.height;
  const engine = new VideoEngine(canvas);
  const env: RenderEnv = {
    items: resolveClips(inputs.clips, inputs.assets),
    captions: inputs.captions,
    transitions: inputs.transitions,
    trackVis: inputs.trackVis,
    mixer: inputs.mixer,
    sequences: inputs.sequences,
    assets: inputs.assets,
  };

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: opts.width, height: opts.height },
    audio: { codec: "aac", sampleRate: 48000, numberOfChannels: 2 },
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      throw e instanceof Error ? e : new Error(String(e));
    },
  });
  const codecs = ["avc1.640028", "avc1.64001f", "avc1.42001f"];
  // 4K (3840x2160 = 32,400 macroblocks) exceeds H.264 High@L4.0's 8,192
  // macroblock frame limit — offer High@L5.1 (36,864) first at >1080p.
  if (opts.width > 1920 || opts.height > 1080) codecs.unshift("avc1.640033");
  let configured = false;
  let lastErr: unknown = null;
  for (const codec of codecs) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width: opts.width,
        height: opts.height,
        bitrate: opts.videoBitrate,
        framerate: opts.fps,
      });
      if (!support.supported) continue;
      videoEncoder.configure({
        codec,
        width: opts.width,
        height: opts.height,
        bitrate: opts.videoBitrate,
        framerate: opts.fps,
      });
      configured = true;
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!configured) {
    throw new Error(
      `H.264 encoding is not supported by this browser${lastErr ? `: ${String(lastErr)}` : "."}`,
    );
  }

  // --- audio (rendered first; muxer sorts by timestamp) ---
  const sampleRate = 48000;
  const audioBuf = await renderAudioMix(inputs, duration, sampleRate);
  // Optional loudness normalization: measure the offline mix and scale it
  // toward -14 LUFS before encoding. Off by default.
  if (opts.normalizeLoudness) {
    const measured = measureIntegratedLoudness(audioBuf);
    const gainDb = gainForTarget(measured, TARGET_LOUDNESS_LUFS);
    applyGainDb(audioBuf, gainDb);
  }
  checkAbort(opts.signal);
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => {
      throw e instanceof Error ? e : new Error(String(e));
    },
  });
  audioEncoder.configure({
    codec: "mp4a.40.2",
    sampleRate,
    numberOfChannels: 2,
    bitrate: opts.audioBitrate,
  });
  const ch0 = audioBuf.getChannelData(0);
  const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : ch0;
  const totalFrames = audioBuf.length;
  const CHUNK = 1024;
  for (let off = 0; off < totalFrames; off += CHUNK) {
    checkAbort(opts.signal);
    const n = Math.min(CHUNK, totalFrames - off);
    const interleaved = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      interleaved[i * 2] = ch0[off + i];
      interleaved[i * 2 + 1] = ch1[off + i];
    }
    const data = new AudioData({
      format: "f32",
      sampleRate,
      numberOfFrames: n,
      numberOfChannels: 2,
      timestamp: Math.round((off / sampleRate) * 1e6),
      data: interleaved.buffer as ArrayBuffer,
    });
    audioEncoder.encode(data);
    data.close();
  }
  await audioEncoder.flush();
  audioEncoder.close();

  // --- video, frame by frame ---
  const totalFramesV = Math.max(1, Math.round(duration * opts.fps));
  try {
    for (let f = 0; f < totalFramesV; f++) {
      checkAbort(opts.signal);
      const t = Math.min(duration - 1e-4, (f / opts.fps));
      await engine.renderFrameAccurate(t, env);
      const us = Math.round((f / opts.fps) * 1e6);
      const frame = new VideoFrame(canvas, {
        timestamp: us,
        duration: Math.round(1e6 / opts.fps),
      });
      videoEncoder.encode(frame, { keyFrame: f % (opts.fps * 4) === 0 });
      frame.close();
      opts.onProgress((f + 1) / totalFramesV);
    }
  } finally {
    try {
      await videoEncoder.flush();
    } catch {
      /* ignore */
    }
    videoEncoder.close();
    engine.dispose();
  }
  checkAbort(opts.signal);

  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: "video/mp4" });
}

/**
 * Export only the timeline's audio mix as a 16-bit WAV file — the same
 * offline mix the MP4 exporter encodes (per-clip/bus FX, ducking, fades,
 * speed ramps, nested sequences), without rendering any video.
 */
export async function renderWAV(
  inputs: ExportInputs,
  opts: { onProgress: (p: number) => void; signal?: AbortSignal; normalizeLoudness?: boolean },
): Promise<Blob> {
  const duration = totalDuration(inputs.clips);
  if (duration <= 0) throw new Error("Nothing to export — the timeline is empty.");
  opts.onProgress(0.1);
  const sampleRate = 48000;
  const audioBuf = await renderAudioMix(inputs, duration, sampleRate);
  checkAbort(opts.signal);
  if (opts.normalizeLoudness) {
    const measured = measureIntegratedLoudness(audioBuf);
    applyGainDb(audioBuf, gainForTarget(measured, TARGET_LOUDNESS_LUFS));
  }
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < Math.min(2, audioBuf.numberOfChannels); ch++) {
    channels.push(audioBuf.getChannelData(ch));
  }
  const bytes = encodeWav(channels, sampleRate);
  opts.onProgress(1);
  return new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
}

/** Quality presets: [label, video bps, audio bps]. */
export const MP4_QUALITIES = [
  { id: "low", label: "Low — smaller file", video: 6_000_000, audio: 128_000 },
  { id: "medium", label: "Medium — balanced", video: 14_000_000, audio: 192_000 },
  { id: "high", label: "High — best quality", video: 28_000_000, audio: 256_000 },
  { id: "ultra", label: "Ultra — 4K ready", video: 40_000_000, audio: 320_000 },
] as const;

export type Mp4QualityId = (typeof MP4_QUALITIES)[number]["id"];
