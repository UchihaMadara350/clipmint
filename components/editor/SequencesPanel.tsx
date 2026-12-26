"use client";

import { useState } from "react";
import type { Sequence } from "./types";
import { formatTime, sequenceDuration } from "./types";

interface SequencesPanelProps {
  sequences: Sequence[];
  activeSeqId: string | null;
  hasSelection: boolean;
  onNest: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
}

export default function SequencesPanel({
  sequences,
  activeSeqId,
  hasSelection,
  onNest,
  onOpen,
  onDelete,
  onRename,
}: SequencesPanelProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  return (
    <div className="flex h-full flex-col gap-2">
      <button
        type="button"
        onClick={onNest}
        disabled={!hasSelection}
        title="Nest the selected clip into a new sequence"
        className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
      >
        Nest selected clip
      </button>
      {sequences.length === 0 && (
        <p className="py-6 text-center text-xs leading-relaxed text-zinc-500">
          No nested sequences yet.
          <br />
          Select a clip and press Nest to group it into a sequence you can
          open, edit and reuse.
        </p>
      )}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {sequences.map((sq) => {
          const open = sq.id === activeSeqId;
          return (
            <div
              key={sq.id}
              className={`rounded-xl border p-2.5 transition ${
                open ? "border-blue-600 bg-blue-950/40" : "border-zinc-800 bg-zinc-900/60"
              }`}
            >
              <div className="flex items-center gap-1.5">
                {renaming === sq.id ? (
                  <input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => {
                      const n = draft.trim();
                      if (n) onRename(sq.id, n);
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    className="min-w-0 flex-1 rounded-md border border-blue-500 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-none"
                    aria-label="Sequence name"
                  />
                ) : (
                  <button
                    type="button"
                    onDoubleClick={() => {
                      setRenaming(sq.id);
                      setDraft(sq.name);
                    }}
                    onClick={() => onOpen(sq.id)}
                    title="Open sequence (or double-click name to rename)"
                    className="min-w-0 flex-1 truncate text-left text-xs font-bold text-zinc-100 hover:text-blue-300"
                  >
                    {sq.name}
                    {open && <span className="ml-1.5 text-[10px] font-semibold text-blue-400">● open</span>}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDelete(sq.id)}
                  title="Delete sequence"
                  className="rounded px-1.5 py-0.5 text-xs text-zinc-500 hover:bg-red-950 hover:text-red-300"
                >
                  ×
                </button>
              </div>
              <p className="mt-1 text-[10px] tabular-nums text-zinc-500">
                {sq.clips.length} clip{sq.clips.length === 1 ? "" : "s"} · {formatTime(sequenceDuration(sq))}
              </p>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] leading-relaxed text-zinc-500">
        Click a sequence here (or double-click a nest clip on the timeline) to
        open it. Double-click a sequence name to rename it. Use the breadcrumb above the timeline to go back.
      </p>
    </div>
  );
}
