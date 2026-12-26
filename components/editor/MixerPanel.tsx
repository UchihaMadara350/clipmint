"use client";

import { useEffect, useRef } from "react";
import type { BusId, BusState, MixerState } from "./types";
import { BUS_IDS } from "./types";
import { MixerAudioFx } from "./AudioFx";

interface MixerPanelProps {
  mixer: MixerState;
  onPatchBus: (b: BusId, patch: Partial<BusState>) => void;
  onPatchMixer: (patch: Partial<MixerState>) => void;
  onMaster: (v: number) => void;
  getLevel: () => number;
  onBeginEdit: () => void;
}

const BUS_LABEL: Record<BusId, string> = {
  VA: "Video audio",
  A1: "A1",
  A2: "A2",
};

function Meter({ getLevel }: { getLevel: () => number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const peak = useRef(0);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const c = ref.current;
      if (c) {
        const ctx = c.getContext("2d");
        if (ctx) {
          const W = c.width;
          const H = c.height;
          const lvl = Math.max(0, Math.min(1, getLevel()));
          peak.current = Math.max(peak.current * 0.985, lvl);
          ctx.clearRect(0, 0, W, H);
          ctx.fillStyle = "#27272a";
          ctx.fillRect(0, 0, W, H);
          const h = Math.floor(lvl * H);
          const grad = ctx.createLinearGradient(0, H, 0, 0);
          grad.addColorStop(0, "#22c55e");
          grad.addColorStop(0.7, "#eab308");
          grad.addColorStop(0.92, "#ef4444");
          ctx.fillStyle = grad;
          ctx.fillRect(0, H - h, W, h);
          const ph = Math.floor(peak.current * H);
          ctx.fillStyle = "#f87171";
          ctx.fillRect(0, H - ph - 2, W, 2);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [getLevel]);
  return <canvas ref={ref} width={14} height={120} className="rounded bg-zinc-800" aria-label="Master level meter" />;
}

export default function MixerPanel({ mixer, onPatchBus, onPatchMixer, onMaster, getLevel, onBeginEdit }: MixerPanelProps) {
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="flex-1 space-y-2.5">
          {BUS_IDS.map((b) => {
            const s = mixer.buses[b];
            return (
              <div key={b} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5">
                  <span className="flex-1 text-xs font-bold text-zinc-200">{BUS_LABEL[b]}</span>
                  <button
                    type="button"
                    onClick={() => onPatchBus(b, { muted: !s.muted })}
                    aria-pressed={s.muted}
                    title={s.muted ? "Unmute" : "Mute"}
                    className={`h-6 w-7 rounded text-[11px] font-bold transition ${
                      s.muted ? "bg-amber-600 text-white" : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={() => onPatchBus(b, { solo: !s.solo })}
                    aria-pressed={s.solo}
                    title={s.solo ? "Unsolo" : "Solo"}
                    className={`h-6 w-7 rounded text-[11px] font-bold transition ${
                      s.solo ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
                    }`}
                  >
                    S
                  </button>
                </div>
                <input
                  type="range"
                  min="0"
                  max="150"
                  value={s.volume}
                  onPointerDown={onBeginEdit}
                  onChange={(e) => onPatchBus(b, { volume: parseInt(e.target.value, 10) })}
                  className="w-full accent-blue-600"
                  aria-label={`${BUS_LABEL[b]} volume`}
                />
                <div className="text-right text-[10px] tabular-nums text-zinc-500">{s.volume}%</div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-col items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
          <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-400">Master</span>
          <Meter getLevel={getLevel} />
          <input
            type="range"
            min="0"
            max="150"
            value={mixer.master}
            onPointerDown={onBeginEdit}
            onChange={(e) => onMaster(parseInt(e.target.value, 10))}
            className="w-full accent-blue-600"
            aria-label="Master volume"
          />
          <div className="text-[10px] tabular-nums text-zinc-500">{mixer.master}%</div>
        </div>
      </div>
      <MixerAudioFx mixer={mixer} onPatchMixer={onPatchMixer} onBeginEdit={onBeginEdit} />
      <p className="text-[11px] leading-relaxed text-zinc-500">
        Mutes and solos also live on the A1/A2 track headers. The export mixes
        every unmuted bus into the final file.
      </p>
    </div>
  );
}
