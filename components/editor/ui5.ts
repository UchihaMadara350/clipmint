/**
 * ClipMint 5.0 UI pure logic — J/K/L shuttle stepping, bin grouping/filter,
 * insert & overwrite range math, first-free-slot search, playhead-follow gating.
 * No DOM: safe to import in node tests.
 */
import type { Asset, Clip, TrackId } from "./types";
import { clipDuration } from "./types";

/* ---------------- J/K/L shuttle ---------------- */

/**
 * Next shuttle speed after a J/K/L press. 0 = paused.
 * L: stopped/reverse -> +1, then 1->2->4->8. J: stopped/forward -> -1, then -1->-2->-4->-8.
 */
export function nextShuttleSpeed(current: number, key: "j" | "k" | "l"): number {
  if (key === "k") return 0;
  if (key === "l") {
    if (current >= 8) return 8;
    if (current >= 1) return Math.min(8, current * 2);
    return 1;
  }
  if (current <= -8) return -8;
  if (current <= -1) return Math.max(-8, current * 2);
  return -1;
}

/** Human label for a shuttle speed, e.g. "2x" or "-4x". */
export function shuttleLabel(speed: number): string {
  if (speed === 0) return "paused";
  return `${speed > 0 ? "" : "-"}${Math.abs(speed)}x`;
}

/* ---------------- bin (project panel) helpers ---------------- */

/** Case-insensitive search across asset name and kind label. */
export function matchAssetQuery(a: Asset, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  return (
    a.name.toLowerCase().includes(query) || a.kind.toLowerCase().includes(query)
  );
}

/**
 * Group assets by bin. binOf maps asset id -> bin name; unassigned assets land
 * in the "" (default) bin. Returns bins sorted with the default bin first.
 */
export function groupAssetsByBin(
  assets: Asset[],
  binOf: Record<string, string>,
): { bin: string; items: Asset[] }[] {
  const groups = new Map<string, Asset[]>();
  for (const a of assets) {
    const b = binOf[a.id] ?? "";
    const list = groups.get(b);
    if (list) list.push(a);
    else groups.set(b, [a]);
  }
  return [...groups.entries()]
    .map(([bin, items]) => ({ bin, items }))
    .sort((x, y) =>
      x.bin === "" ? -1 : y.bin === "" ? 1 : x.bin.localeCompare(y.bin),
    );
}

/** Bin display name ("" = the default bin). */
export function binDisplayName(bin: string): string {
  return bin === "" ? "Main bin" : bin;
}

/* ---------------- insert / overwrite ---------------- */

/** Timeline track a source asset belongs on. */
export function targetTrackForAsset(kind: Asset["kind"]): TrackId {
  return kind === "audio" ? "A1" : "V1";
}

/**
 * Effective source range from the Source Monitor's in/out marks.
 * Images default to a 5s still; marks are clamped into the asset duration and
 * a zero/negative range falls back to 0.5s.
 */
export function sourceRangeFor(
  asset: Asset,
  inPt: number | null,
  outPt: number | null,
): { in: number; out: number } {
  const dur = asset.kind === "image" ? 5 : Math.max(0.1, asset.duration);
  const i = inPt == null ? 0 : Math.max(0, Math.min(dur, inPt));
  let o = outPt == null ? dur : Math.max(0, Math.min(dur, outPt));
  if (o <= i) o = Math.min(dur, i + 0.5);
  return { in: i, out: o };
}

/**
 * First start time >= t on a track where a clip of `dur` seconds fits without
 * overlapping existing clips. Identical to the timeline placement rule used
 * for drops and adds.
 */
export function firstFreeSlotPure(
  clips: Clip[],
  track: TrackId,
  t: number,
  dur: number,
): number {
  const onTrack = clips
    .filter((c) => c.track === track)
    .sort((a, b) => a.start - b.start);
  let s = Math.max(0, t);
  for (const c of onTrack) {
    const e = c.start + clipDuration(c);
    if (s < e - 1e-6 && s + dur > c.start + 1e-6) s = e;
  }
  return s;
}

/**
 * Ids of clips on the given tracks intersecting [start, end). Used by
 * overwrite: everything under the target range is replaced.
 */
export function overlappingClipIds(
  clips: Clip[],
  tracks: TrackId[],
  start: number,
  end: number,
  excludeId?: string,
): string[] {
  return clips
    .filter(
      (c) =>
        c.id !== excludeId &&
        tracks.includes(c.track) &&
        c.start < end - 1e-6 &&
        c.start + clipDuration(c) > start + 1e-6,
    )
    .map((c) => c.id);
}

/* ---------------- playhead follow ---------------- */

/**
 * Whether the timeline may auto-scroll to keep the playhead visible.
 * Returns false for `pauseMs` after the user scrolled manually, so playback
 * follow never fights the user's own scrolling.
 */
export function mayFollowPlayhead(
  lastManualScrollMs: number,
  nowMs: number,
  pauseMs = 3000,
): boolean {
  return nowMs - lastManualScrollMs >= pauseMs;
}

/** Clamp a clip speed to the UI-editable range. */
export function clampClipSpeed(v: number): number {
  if (!isFinite(v)) return 1;
  return Math.min(4, Math.max(0.25, v));
}
