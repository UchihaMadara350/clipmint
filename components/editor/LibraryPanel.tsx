"use client";

import type { Clip, EffectType, TransitionType } from "./types";
import { EFFECT_DEFS, TRANSITION_DEFS } from "./types";

interface LibraryPanelProps {
  selectedClip: Clip | null;
  onApplyEffect: (type: EffectType) => void;
  onApplyTransition: (type: TransitionType) => void;
}

export default function LibraryPanel({
  selectedClip,
  onApplyEffect,
  onApplyTransition,
}: LibraryPanelProps) {
  return (
    <div className="scrollbar-thin flex h-full flex-col gap-4 overflow-y-auto">
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Video effects
        </h3>
        <p className="mb-2 text-[11px] leading-relaxed text-zinc-500">
          Drag an effect onto a timeline clip, or select a clip and press Apply.
        </p>
        <ul className="space-y-1.5">
          {EFFECT_DEFS.map((d) => (
            <li
              key={d.type}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("clipmint/effect", d.type);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onDoubleClick={() => onApplyEffect(d.type)}
              className="flex cursor-grab items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-2 transition hover:border-blue-600 active:cursor-grabbing"
              title="Drag onto a clip, or double-click to apply to the selected clip"
            >
              <span className="flex-1 text-xs font-medium text-zinc-200">{d.label}</span>
              <button
                type="button"
                disabled={!selectedClip || selectedClip.kind === "audio"}
                onClick={() => onApplyEffect(d.type)}
                className="rounded-md bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-300 transition hover:bg-blue-600 hover:text-white disabled:opacity-30"
              >
                Apply
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Video transitions
        </h3>
        <p className="mb-2 text-[11px] leading-relaxed text-zinc-500">
          Drag a transition onto a cut marker (+) on the timeline, or select a
          clip and apply it to the cut at its start.
        </p>
        <ul className="space-y-1.5">
          {TRANSITION_DEFS.map((d) => (
            <li
              key={d.type}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("clipmint/transition", d.type);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onDoubleClick={() => onApplyTransition(d.type)}
              className="flex cursor-grab items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-2 transition hover:border-blue-600 active:cursor-grabbing"
              title="Drag onto a cut marker, or double-click to apply to the selected clip's in-point"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded bg-blue-900 text-[10px] font-bold text-blue-300">
                T
              </span>
              <span className="flex-1 text-xs font-medium text-zinc-200">{d.label}</span>
              <button
                type="button"
                disabled={!selectedClip || selectedClip.kind === "audio"}
                onClick={() => onApplyTransition(d.type)}
                className="rounded-md bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-300 transition hover:bg-blue-600 hover:text-white disabled:opacity-30"
              >
                Apply
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
