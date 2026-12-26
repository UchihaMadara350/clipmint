/** Caption helpers: SRT generation. DOM-free, unit-testable. */
import { uid, type TextOverlay } from "./types";
import { captionsToWords, mergeRanges, rippleShift, wordCoveredByRanges } from "./textedit";

/** HH:MM:SS,mmm */
export function formatSrtTime(s: number): string {
  const t = Math.max(0, s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = Math.floor(t % 60);
  const ms = Math.floor((t % 1) * 1000);
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${pad(h)}:${pad(m)}:${pad(sec)},${pad(ms, 3)}`;
}

export function captionsToSRT(overlays: TextOverlay[]): string {
  const sorted = [...overlays].sort((a, b) => a.start - b.start);
  return (
    sorted
      .map(
        (o, i) =>
          `${i + 1}\n${formatSrtTime(o.start)} --> ${formatSrtTime(o.end)}\n${o.text.trim()}\n`,
      )
      .join("\n") + (sorted.length > 0 ? "\n" : "")
  );
}

export function downloadSRT(overlays: TextOverlay[], filename: string): void {
  const blob = new Blob([captionsToSRT(overlays)], { type: "text/srt" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".srt") ? filename : `${filename}.srt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Remove timeline ranges from captions after a text-based ripple delete.
 * Words covered by a deleted range are dropped; each surviving run of
 * consecutive words becomes a caption keeping the original position,
 * size and color. Surviving captions are ripple-shifted left by the
 * deleted lengths before them, matching rangesToRippleDelete. Pure.
 */
export function deleteRangesFromCaptions(
  captions: TextOverlay[],
  ranges: [number, number][],
): TextOverlay[] {
  const merged = mergeRanges(ranges);
  if (merged.length === 0) return captions;
  const words = captionsToWords(captions);
  const byCaption = new Map<string, typeof words>();
  for (const w of words) {
    const list = byCaption.get(w.captionId);
    if (list) list.push(w);
    else byCaption.set(w.captionId, [w]);
  }
  const out: TextOverlay[] = [];
  for (const cap of captions) {
    const ws = (byCaption.get(cap.id) ?? []).filter(
      (w) => !wordCoveredByRanges(w, merged),
    );
    if (ws.length === 0) continue;
    // Split surviving words into contiguous runs (by word index).
    let runStart = 0;
    const runs: (typeof ws)[] = [];
    for (let i = 1; i <= ws.length; i++) {
      if (i === ws.length || ws[i].index !== ws[i - 1].index + 1) {
        runs.push(ws.slice(runStart, i));
        runStart = i;
      }
    }
    for (const run of runs) {
      const shift = rippleShift(run[0].start, merged);
      out.push({
        ...cap,
        id: uid("ov"),
        text: run.map((w) => w.word).join(" "),
        start: Math.max(0, run[0].start - shift),
        end: Math.max(0, run[run.length - 1].end - shift),
      });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}
