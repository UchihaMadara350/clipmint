"use client";

import { useMemo, useRef, useState } from "react";
import type { TextOverlay } from "./types";
import { captionsToWords, wordsToRanges, type Word } from "./textedit";

export interface TranscriptPanelProps {
  captions: TextOverlay[];
  /** Current playhead time, seconds. */
  currentTime: number;
  onSeek: (t: number) => void;
  /** Ripple-delete the given timeline ranges from all tracks. */
  onDeleteRanges: (ranges: [number, number][]) => void;
  /**
   * Optional: import word-timed captions from an external source.
   * Unused by default; the coordinator may wire it to a future
   * word-level STT import.
   */
  onImportWords?: (words: Word[]) => void;
}

export default function TranscriptPanel({
  captions,
  currentTime,
  onSeek,
  onDeleteRanges,
}: TranscriptPanelProps) {
  const words = useMemo(() => captionsToWords(captions), [captions]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchorRef = useRef<number>(-1);
  const draggingRef = useRef(false);

  const byCaption = useMemo(() => {
    const groups: { caption: TextOverlay; words: Word[] }[] = [];
    const capById = new Map(captions.map((c) => [c.id, c]));
    for (const w of words) {
      const cap = capById.get(w.captionId);
      if (!cap) continue;
      const g = groups[groups.length - 1];
      if (g && g.caption.id === cap.id) g.words.push(w);
      else groups.push({ caption: cap, words: [w] });
    }
    return groups;
  }, [words, captions]);

  const activeId = useMemo(() => {
    for (const w of words) {
      if (currentTime >= w.start && currentTime < w.end) return w.id;
    }
    return null;
  }, [words, currentTime]);

  const wordIndex = (id: string) => words.findIndex((w) => w.id === id);

  const selectRange = (fromIdx: number, toIdx: number, additive: boolean) => {
    const [a, b] = fromIdx <= toIdx ? [fromIdx, toIdx] : [toIdx, fromIdx];
    setSelected((prev) => {
      const next = additive ? new Set(prev) : new Set<string>();
      for (let i = a; i <= b; i++) next.add(words[i].id);
      return next;
    });
  };

  const handleWordDown = (e: React.MouseEvent, w: Word) => {
    const idx = wordIndex(w.id);
    if (e.shiftKey && anchorRef.current >= 0) {
      selectRange(anchorRef.current, idx, e.metaKey || e.ctrlKey);
    } else {
      anchorRef.current = idx;
      setSelected(new Set([w.id]));
      draggingRef.current = true;
    }
  };

  const handleWordEnter = (w: Word) => {
    if (!draggingRef.current || anchorRef.current < 0) return;
    selectRange(anchorRef.current, wordIndex(w.id), false);
  };

  const endDrag = () => {
    draggingRef.current = false;
  };

  const clearSelection = () => {
    setSelected(new Set());
    anchorRef.current = -1;
  };

  const removeSelected = () => {
    if (selected.size === 0) return;
    onDeleteRanges(wordsToRanges(selected, words));
    clearSelection();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key === "Delete" || e.key === "Backspace") && selected.size > 0) {
      e.preventDefault();
      removeSelected();
    } else if (e.key === "Escape") {
      clearSelection();
    }
  };

  if (words.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Transcript</p>
        <p className="text-sm text-zinc-500">No transcript yet.</p>
        <p className="text-xs text-zinc-600">
          Transcribe or import captions first — use the Captions tab&apos;s auto-transcribe,
          then edit the timeline by deleting words here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col" onKeyDown={onKeyDown} tabIndex={0}>
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
          Transcript{" "}
          <span className="text-zinc-600">
            {words.length} words{selected.size > 0 ? ` · ${selected.size} selected` : ""}
          </span>
        </p>
        <div className="flex gap-1.5">
          {selected.size > 0 && (
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={removeSelected}
            disabled={selected.size === 0}
            title="Ripple-delete the selected words from all tracks"
            className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-600"
          >
            Delete ({selected.size})
          </button>
        </div>
      </div>
      <div
        className="min-h-0 flex-1 select-none overflow-y-auto p-3"
        onMouseUp={endDrag}
        onMouseLeave={endDrag}
      >
        {byCaption.map(({ caption, words: ws }) => (
          <p key={caption.id} className="mb-2.5 leading-7">
            {ws.map((w) => {
              const isActive = w.id === activeId;
              const isSel = selected.has(w.id);
              return (
                <span
                  key={w.id}
                  onMouseDown={(e) => handleWordDown(e, w)}
                  onMouseEnter={() => handleWordEnter(w)}
                  onClick={() => onSeek(w.start)}
                  title={`${w.start.toFixed(2)}s – ${w.end.toFixed(2)}s`}
                  className={[
                    "cursor-pointer rounded px-0.5 text-[13px] transition-colors",
                    isSel
                      ? "bg-blue-600/70 text-white"
                      : isActive
                        ? "bg-amber-400/80 text-black"
                        : "text-zinc-300 hover:bg-zinc-700/60 hover:text-white",
                  ].join(" ")}
                >
                  {w.word}{" "}
                </span>
              );
            })}
          </p>
        ))}
        <p className="mt-3 border-t border-zinc-800 pt-2 text-[11px] leading-5 text-zinc-600">
          Click a word to jump the playhead. Shift-click or drag to select. Delete removes the
          selected words from the timeline and closes the gaps. Word timings are evenly split
          across each caption — approximate.
        </p>
      </div>
    </div>
  );
}
