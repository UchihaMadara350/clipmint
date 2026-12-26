/**
 * Text-based editing: word model derived from captions + ripple delete.
 *
 * DOM-free and unit-testable. Word timings are an APPROXIMATION: the
 * transcriber (transcribe.ts, Web Speech API) only exposes segment-level
 * timestamps, so each caption's text is split into words spread evenly
 * across its [start, end] range. True word-level timestamps would need an
 * offline STT engine; until then, ripple-deleting by word removes the
 * word's proportional slice of its caption's range.
 */
import { clipDuration, clipEnd, evalKfs, sourceTimeAt, uid, type Clip, type Keyframe, type TextOverlay } from "./types";

/** A single word with an approximate timeline range. */
export interface Word {
  id: string;
  word: string;
  start: number;
  end: number;
  captionId: string;
  /** Position of the word inside its caption. */
  index: number;
}

/**
 * Split captions into words, spreading each caption's words evenly over
 * its [start, end] range. See module doc for the approximation caveat.
 */
export function captionsToWords(captions: TextOverlay[]): Word[] {
  const words: Word[] = [];
  const sorted = [...captions].sort((a, b) => a.start - b.start || a.end - b.end);
  for (const cap of sorted) {
    const parts = cap.text.split(/\s+/).filter((w) => w.length > 0);
    if (parts.length === 0) continue;
    const span = Math.max(0.05, cap.end - cap.start);
    const per = span / parts.length;
    parts.forEach((word, i) => {
      words.push({
        id: `${cap.id}-w${i}`,
        word,
        start: cap.start + i * per,
        end: Math.min(cap.end, cap.start + (i + 1) * per),
        captionId: cap.id,
        index: i,
      });
    });
  }
  return words;
}

/** Merge overlapping/adjacent ranges, sorted ascending. Pure. */
export function mergeRanges(ranges: [number, number][], eps = 1e-3): [number, number][] {
  const clean = ranges
    .map(([s, e]) => [Math.min(s, e), Math.max(s, e)] as [number, number])
    .filter(([s, e]) => e - s > 1e-6)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: [number, number][] = [];
  for (const [s, e] of clean) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + eps) {
      last[1] = Math.max(last[1], e);
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

/**
 * Total deleted length strictly before timeline time t, for merged
 * ascending ranges. Used to ripple-shift surviving items left.
 */
export function rippleShift(t: number, merged: [number, number][]): number {
  let s = 0;
  for (const [rs, re] of merged) {
    if (re <= t + 1e-6) s += re - rs;
    else break;
  }
  return s;
}

/**
 * Convert a set of selected word ids into merged timeline ranges.
 * Words not found in `words` are ignored.
 */
export function wordsToRanges(selectedWordIds: Set<string> | string[], words: Word[]): [number, number][] {
  const sel = selectedWordIds instanceof Set ? selectedWordIds : new Set(selectedWordIds);
  const ranges: [number, number][] = [];
  for (const w of words) {
    if (sel.has(w.id)) ranges.push([w.start, w.end]);
  }
  return mergeRanges(ranges);
}

/**
 * Ripple-delete timeline ranges from every clip on every track.
 *
 * For each range [rs, re) of length d: the overlapped portion is removed
 * from any clip it touches, and everything after `re` shifts left by `d`,
 * closing the gap (Premiere-style ripple delete). Clips fully inside a
 * range are dropped; clips partially overlapped are trimmed or split.
 *
 * Keyframes follow the same convention as splitClipAt in Editor.tsx:
 * keyframes are clip-local, so a clip that merely shifts keeps its
 * keyframes untouched, while split/trimmed pieces keep the keyframes in
 * their surviving window, re-based to the new clip-local origin.
 * Time-remapped clips use sourceTimeAt() so source in/out points stay
 * frame-accurate.
 *
 * Pure: returns a new clip array, never mutates inputs.
 */
export function rangesToRippleDelete(clips: Clip[], ranges: [number, number][]): Clip[] {
  const merged = mergeRanges(ranges);
  if (merged.length === 0) return clips;

  const EPS = 1e-6;
  const MIN_DUR = 0.05;

  /** Total deleted length strictly before timeline time t. */
  const shiftBefore = (t: number): number => rippleShift(t, merged);

  const keepWindow = (
    kfs: Keyframe[] | undefined,
    base: number,
    localA: number,
    localB: number,
  ): Keyframe[] | undefined => {
    if (!kfs || kfs.length === 0) return kfs;
    const span = localB - localA;
    const kept = kfs
      .filter((k) => k.t >= localA - EPS && k.t <= localB + EPS)
      .map((k) => ({ ...k, t: k.t - localA }));
    // Preserve the curve shape across the cut: sample the original curve
    // at the fragment boundaries unless a keyframe already sits there.
    // (Same spirit as splitClipAt, which keeps the shared boundary
    // keyframe on both sides of a razor cut.)
    if (!kept.some((k) => Math.abs(k.t) < 1e-6)) {
      kept.push({ t: 0, v: evalKfs(kfs, base, localA) });
    }
    if (!kept.some((k) => Math.abs(k.t - span) < 1e-6)) {
      kept.push({ t: span, v: evalKfs(kfs, base, localB) });
    }
    return kept.sort((a, b) => a.t - b.t);
  };

  const out: Clip[] = [];
  for (const c of clips) {
    const cs = c.start;
    const ce = clipEnd(c);
    if (ce - cs < EPS) {
      out.push(c);
      continue;
    }

    // Surviving timeline intervals after removing all ranges.
    const kept: [number, number][] = [];
    let cursor = cs;
    for (const [rs, re] of merged) {
      if (re <= cs + EPS) continue;
      if (rs >= ce - EPS) break;
      if (rs > cursor + EPS) kept.push([cursor, Math.min(rs, ce)]);
      cursor = Math.max(cursor, re);
      if (cursor >= ce - EPS) break;
    }
    if (cursor < ce - EPS) kept.push([cursor, ce]);

    if (kept.length === 0) continue; // fully deleted

    const shift0 = shiftBefore(cs);
    // Untouched by any range: single interval identical to the clip.
    if (kept.length === 1 && Math.abs(kept[0][0] - cs) < EPS && Math.abs(kept[0][1] - ce) < EPS) {
      out.push(shift0 > EPS ? { ...c, start: cs - shift0 } : c);
      continue;
    }

    kept.forEach(([a, b], idx) => {
      if (b - a < MIN_DUR) return;
      const localA = a - cs;
      const localB = b - cs;
      const piece: Clip = {
        ...c,
        id: idx === 0 ? c.id : uid("clip"),
        start: a - shiftBefore(a),
        in: sourceTimeAt(c, Math.max(0, localA)),
        out: sourceTimeAt(c, Math.max(0, localB)),
        volKfs: (keepWindow(c.volKfs, c.volume, localA, localB) ?? []) as Keyframe[],
        speedKfs: (keepWindow(c.speedKfs, 1, localA, localB) ?? []) as Keyframe[],
        kfs: {
          x: keepWindow(c.kfs.x, c.posX, localA, localB),
          y: keepWindow(c.kfs.y, c.posY, localA, localB),
          scale: keepWindow(c.kfs.scale, c.scale, localA, localB),
          rotation: keepWindow(c.kfs.rotation, c.rotation, localA, localB),
          opacity: keepWindow(c.kfs.opacity, c.opacity, localA, localB),
        },
      };
      // Guard against float drift producing an empty source window.
      if (piece.out - piece.in > 1e-4 || clipDuration(piece) >= MIN_DUR - 1e-3) out.push(piece);
    });
  }
  return out;
}

/**
 * True when the word range is (mostly) covered by any of the ranges.
 * Used by caption cleanup after a ripple delete.
 */
export function wordCoveredByRanges(word: Word, ranges: [number, number][], eps = 1e-3): boolean {
  for (const [rs, re] of ranges) {
    const overlap = Math.min(word.end, re) - Math.max(word.start, rs);
    if (overlap >= (word.end - word.start) * 0.5 - eps && overlap > 0) return true;
  }
  return false;
}
