"use client";

import type { Asset } from "./types";
import { uid } from "./types";

/**
 * Loads an uploaded file into an Asset: object URL, duration, poster +
 * filmstrip thumbnails, and (for video) a decoded audio waveform.
 * Everything is derived locally — the file never leaves the device.
 */

const FILM_COUNT = 5;
const THUMB_W = 160;
const THUMB_H = 90;

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sw: number,
  sh: number,
): void {
  const scale = Math.max(THUMB_W / sw, THUMB_H / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(source, (THUMB_W - dw) / 2, (THUMB_H - dh) / 2, dw, dh);
}

function captureFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): string | null {
  if (video.videoWidth === 0 || video.videoHeight === 0) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, THUMB_W, THUMB_H);
  drawCover(ctx, video, video.videoWidth, video.videoHeight);
  return canvas.toDataURL("image/jpeg", 0.7);
}

function seekTo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const onSeeked = () => {
      video.removeEventListener("seeked", onSeeked);
      resolve();
    };
    video.addEventListener("seeked", onSeeked);
    try {
      const t = Math.max(0, Math.min(time, (video.duration || time + 1) - 0.1));
      const v = video as HTMLVideoElement & { fastSeek?: (t: number) => void };
      if (typeof v.fastSeek === "function") v.fastSeek(t);
      else video.currentTime = t;
    } catch {
      video.removeEventListener("seeked", onSeeked);
      resolve();
    }
    // Safety: never hang forever on a seek that never completes.
    window.setTimeout(() => {
      video.removeEventListener("seeked", onSeeked);
      resolve();
    }, 2500);
  });
}

function loadVideoMeta(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    const to = window.setTimeout(() => reject(new Error("timeout")), 15000);
    video.addEventListener("loadedmetadata", () => {
      window.clearTimeout(to);
      resolve();
    }, { once: true });
    video.addEventListener("error", () => {
      window.clearTimeout(to);
      reject(new Error("could not load video"));
    }, { once: true });
  });
}

/** Decode audio peaks for the waveform. Fails silently → null. */
async function buildWaveform(url: string): Promise<number[] | null> {  try {
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const actx = new AC();
    const audio = await actx.decodeAudioData(buf);
    void actx.close().catch(() => undefined);
    const data = audio.getChannelData(0);
    const peaks: number[] = [];
    const N = 120;
    const step = Math.max(1, Math.floor(data.length / N));
    for (let i = 0; i < N; i++) {
      const start = i * step;
      let max = 0;
      for (let j = start; j < Math.min(start + step, data.length); j += 4) {
        const v = Math.abs(data[j]);
        if (v > max) max = v;
      }
      peaks.push(Math.min(1, max));
    }
    return peaks;
  } catch {
    return null;
  }
}

export async function loadAsset(file: File): Promise<Asset> {
  const isVideo = file.type.startsWith("video/");
  const isImage = file.type.startsWith("image/");
  const isAudio = file.type.startsWith("audio/");
  if (!isVideo && !isImage && !isAudio) {
    throw new Error(`"${file.name}" is not a video, audio or image file.`);
  }
  const url = URL.createObjectURL(file);
  const id = uid("asset");

  if (isImage) {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not read "${file.name}".`));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = THUMB_W;
    canvas.height = THUMB_H;
    const ctx = canvas.getContext("2d")!;
    drawCover(ctx, img, img.naturalWidth, img.naturalHeight);
    const thumb = canvas.toDataURL("image/jpeg", 0.7);
    return {
      id,
      kind: "image",
      name: file.name,
      url,
      // Images get a large trimmable window; new image clips default to 5s.
      duration: 3600,
      thumb,
      filmstrip: [thumb],
      waveform: null,
    };
  }

  if (isAudio) {
    const audio = document.createElement("audio");
    audio.preload = "auto";
    const meta = loadVideoMeta(audio as unknown as HTMLVideoElement);
    audio.src = url;
    await meta;
    const duration =
      isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    if (duration <= 0) {
      URL.revokeObjectURL(url);
      throw new Error(`Could not read the duration of "${file.name}".`);
    }
    const waveform = await buildWaveform(url);
    return {
      id,
      kind: "audio",
      name: file.name,
      url,
      duration,
      thumb: "",
      filmstrip: [],
      waveform,
    };
  }

  // Video path
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  const meta = loadVideoMeta(video);
  video.src = url;
  await meta;
  const duration = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  if (duration <= 0) {
    URL.revokeObjectURL(url);
    throw new Error(`Could not read the duration of "${file.name}".`);
  }
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const filmstrip: string[] = [];
  for (let i = 0; i < FILM_COUNT; i++) {
    const t = duration * (0.08 + (0.84 * i) / (FILM_COUNT - 1));
    await seekTo(video, t);
    const frame = captureFrame(video, canvas);
    if (frame) filmstrip.push(frame);
  }
  const thumb = filmstrip[0] ?? "";
  video.removeAttribute("src");
  video.load();
  const waveform = await buildWaveform(url);
  return { id, kind: "video", name: file.name, url, duration, thumb, filmstrip, waveform };
}

/** Revoke the object URL so the browser can free the file's memory. */
export function revokeAsset(asset: Asset): void {
  try {
    URL.revokeObjectURL(asset.url);
  } catch {
    /* already revoked */
  }
}
