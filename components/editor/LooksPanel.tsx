"use client";

import { LOOKS, makeLookEffects, type LookDef } from "./looks";

interface LooksPanelProps {
  hasSelection: boolean;
  onApplyToClip: (look: LookDef) => void;
  onApplyAsAdjustment: (look: LookDef) => void;
}

/** One-click cinematic color presets. */
export default function LooksPanel({
  hasSelection,
  onApplyToClip,
  onApplyAsAdjustment,
}: LooksPanelProps) {
  return (
    <div className="scrollbar-thin -mr-1 max-h-full overflow-y-auto pr-1">
      <p className="mb-2 text-[11px] leading-relaxed text-zinc-500">
        Apply a cinematic grade to the selected clip — or stamp it onto a new
        adjustment layer to grade a whole scene at once.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {LOOKS.map((look) => (
          <div
            key={look.id}
            className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/60"
          >
            <div className="h-14 w-full" style={{ background: look.swatch }} aria-hidden />
            <div className="p-2">
              <p className="text-xs font-bold text-zinc-100">{look.name}</p>
              <p className="mb-2 min-h-8 text-[10px] leading-snug text-zinc-500">
                {look.description}
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  disabled={!hasSelection}
                  onClick={() => onApplyToClip(look)}
                  title={hasSelection ? `Apply ${look.name} to the selected clip` : "Select a clip first"}
                  className="flex-1 rounded-md bg-zinc-800 px-1.5 py-1 text-[10px] font-bold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
                >
                  Clip
                </button>
                <button
                  type="button"
                  onClick={() => onApplyAsAdjustment(look)}
                  title={`New adjustment layer with ${look.name}`}
                  className="flex-1 rounded-md bg-blue-600 px-1.5 py-1 text-[10px] font-bold text-white transition hover:bg-blue-500"
                >
                  + Layer
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-zinc-600">
        Looks are effect stacks — after applying, fine-tune every slider in
        Effect Controls.
      </p>
    </div>
  );
}

export { makeLookEffects };
