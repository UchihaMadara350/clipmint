"use client";

import { TITLE_PRESETS } from "./titleTemplates";

interface TitlesPanelProps {
  onApplyPreset: (presetId: string) => void;
  onAddIntro: () => void;
}

/**
 * Title template presets: one click drops an animated text clip on the
 * timeline. "Add intro" inserts a 5-second animated title card at t = 0.
 * All animations are keyframed in the engine, so preview and offline export
 * render identically.
 */
export default function TitlesPanel({ onApplyPreset, onAddIntro }: TitlesPanelProps) {
  return (
    <div className="scrollbar-thin flex h-full flex-col gap-4 overflow-y-auto">
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Intro
        </h3>
        <button
          type="button"
          onClick={onAddIntro}
          className="w-full rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-blue-500"
        >
          Add intro — 5s title card at start
        </button>
        <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-500">
          Places an animated cinematic title card at the very start of the
          timeline. Edit its text in Effect Controls after adding.
        </p>
      </section>

      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Title templates
        </h3>
        <p className="mb-2 text-[11px] leading-relaxed text-zinc-500">
          One click adds an animated title at the playhead. Fully editable
          afterwards in Effect Controls.
        </p>
        <ul className="space-y-1.5">
          {TITLE_PRESETS.map((p) => (
            <li
              key={p.id}
              className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-2 transition hover:border-blue-600"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-blue-900 text-[10px] font-bold text-blue-300">
                T
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-zinc-200">
                  {p.name}
                </span>
                <span className="block truncate text-[10px] text-zinc-500">
                  {p.blurb}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onApplyPreset(p.id)}
                className="shrink-0 rounded-md bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-300 transition hover:bg-blue-600 hover:text-white"
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
