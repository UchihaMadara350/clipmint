"use client";

import { useState } from "react";
import {
  AUDIO_FX_DEFS,
  BUS_IDS,
  type AudioFxInstance,
  type AudioFxType,
  type BusId,
  type DuckRole,
  type MixerState,
  makeAudioFx,
} from "./types";

const BUS_LABEL: Record<BusId, string> = { VA: "Video audio", A1: "A1", A2: "A2" };
const DUCK_ROLES: { value: DuckRole; label: string }[] = [
  { value: "none", label: "None" },
  { value: "dialogue", label: "Dialogue" },
  { value: "music", label: "Music" },
];

function toggleBtn(active: boolean) {
  return `h-6 px-2 rounded text-[11px] font-bold transition ${
    active ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
  }`;
}

function formatVal(v: number, step: number) {
  const decimals = step < 1 ? Math.max(0, -Math.floor(Math.log10(step))) : 0;
  return v.toFixed(decimals);
}

type ParamDef = { key: string; label: string; min: number; max: number; step: number; def: number };

/* ---------------- FxChainEditor ---------------- */

/**
 * One-click "Enhance speech" preset values: dialogue-tuned gate + EQ +
 * compressor. Applied on top of any existing chain — same-type instances
 * are retuned in place (kept enabled), missing ones are added.
 */
const ENHANCE_SPEECH: { type: AudioFxType; params: Record<string, number> }[] = [
  // Gate: cut room tone between words, fast attack so onsets survive.
  { type: "gate", params: { threshold: -50, attack: 0.003, release: 0.2 } },
  // EQ: -8 dB rumble cut, +3 dB presence, +4 dB clarity.
  { type: "eq", params: { low: -8, mid: 3, high: 4 } },
  // Compressor: gentle 4:1 to even out dialogue dynamics.
  {
    type: "compressor",
    params: { threshold: -20, ratio: 4, attack: 0.02, release: 0.3, knee: 12, makeup: 0 },
  },
];

export function applyEnhanceSpeech(fx: AudioFxInstance[]): AudioFxInstance[] {
  const next = [...fx];
  for (const preset of ENHANCE_SPEECH) {
    const idx = next.findIndex((f) => f.type === preset.type);
    const base = idx >= 0 ? next[idx] : makeAudioFx(preset.type);
    const merged: AudioFxInstance = {
      ...base,
      enabled: true,
      params: { ...base.params, ...preset.params },
    };
    if (idx >= 0) next[idx] = merged;
    else next.push(merged);
  }
  return next;
}

export function FxChainEditor({
  fx,
  onChange,
  onBeginEdit,
}: {
  fx: AudioFxInstance[];
  onChange: (next: AudioFxInstance[]) => void;
  onBeginEdit: () => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
        <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
          Presets
        </span>
        <button
          type="button"
          onClick={() => {
            onBeginEdit();
            onChange(applyEnhanceSpeech(fx));
          }}
          title="Preset: noise gate + EQ + compressor tuned for dialogue"
          className={toggleBtn(false)}
        >
          Enhance speech
        </button>
      </div>
      {AUDIO_FX_DEFS.map((def) => {
        const inst = fx.find((f) => f.type === def.type);
        return (
          <FxSection
            key={def.type}
            defType={def.type}
            label={def.label}
            params={def.params}
            fx={fx}
            inst={inst}
            onChange={onChange}
            onBeginEdit={onBeginEdit}
          />
        );
      })}
    </div>
  );
}

function FxSection({
  defType,
  label,
  params,
  fx,
  inst,
  onChange,
  onBeginEdit,
}: {
  defType: AudioFxType;
  label: string;
  params: ParamDef[];
  fx: AudioFxInstance[];
  inst: AudioFxInstance | undefined;
  onChange: (next: AudioFxInstance[]) => void;
  onBeginEdit: () => void;
}) {
  if (!inst) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
        <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
          {label}
        </span>
        <button
          type="button"
          onClick={() => {
            onBeginEdit();
            onChange([...fx, makeAudioFx(defType)]);
          }}
          className={toggleBtn(false)}
        >
          + Add
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
          {label}
        </span>
        <button
          type="button"
          onClick={() => {
            onBeginEdit();
            onChange(fx.map((f) => (f.id === inst.id ? { ...f, enabled: !f.enabled } : f)));
          }}
          aria-pressed={inst.enabled}
          title={inst.enabled ? "Bypass effect" : "Enable effect"}
          className={toggleBtn(inst.enabled)}
        >
          {inst.enabled ? "On" : "Off"}
        </button>
        <button
          type="button"
          onClick={() => {
            onBeginEdit();
            onChange(fx.filter((f) => f.id !== inst.id));
          }}
          title={`Remove ${label}`}
          className="h-6 w-6 rounded text-[11px] font-bold text-zinc-400 transition hover:bg-zinc-700 hover:text-zinc-200"
        >
          ×
        </button>
      </div>
      {inst.enabled && (
        <div className="mt-2 space-y-1.5">
          {params.map((p) => {
            const v = inst.params[p.key] ?? p.def;
            return (
              <div key={p.key} className="flex items-center gap-2">
                <span className="w-24 shrink-0 truncate text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  {p.label}
                </span>
                <input
                  type="range"
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={v}
                  onPointerDown={onBeginEdit}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChange(
                      fx.map((f) =>
                        f.id === inst.id ? { ...f, params: { ...f.params, [p.key]: val } } : f
                      )
                    );
                  }}
                  className="w-full accent-blue-600"
                />
                <span className="w-10 shrink-0 text-right font-mono text-[11px] text-zinc-300">
                  {formatVal(v, p.step)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------- ClipAudioFx ---------------- */

export function ClipAudioFx({
  fx,
  duckRole,
  onFx,
  onRole,
  onBeginEdit,
}: {
  fx: AudioFxInstance[];
  duckRole: DuckRole;
  onFx: (next: AudioFxInstance[]) => void;
  onRole: (role: DuckRole) => void;
  onBeginEdit: () => void;
}) {
  return (
    <div className="space-y-2.5">
      <FxChainEditor fx={fx} onChange={onFx} onBeginEdit={onBeginEdit} />
      <DuckRoleRow value={duckRole} onChange={onRole} onBeginEdit={onBeginEdit} />
    </div>
  );
}

function DuckRoleRow({
  value,
  onChange,
  onBeginEdit,
}: {
  value: DuckRole;
  onChange: (role: DuckRole) => void;
  onBeginEdit: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
      <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
        Ducking role
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as DuckRole)}
        onPointerDown={onBeginEdit}
        className="h-7 rounded bg-zinc-800 px-2 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-blue-600"
      >
        {DUCK_ROLES.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ---------------- MixerAudioFx ---------------- */

export function MixerAudioFx({
  mixer,
  onPatchMixer,
  onBeginEdit,
}: {
  mixer: MixerState;
  onPatchMixer: (patch: Partial<MixerState>) => void;
  onBeginEdit: () => void;
}) {
  const [open, setOpen] = useState<Record<BusId, boolean>>({ VA: true, A1: false, A2: false });
  const { ducking, limiter } = mixer;

  return (
    <div className="space-y-2.5">
      {BUS_IDS.map((b) => {
        const isOpen = open[b];
        return (
          <div key={b} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
            <button
              type="button"
              onClick={() => {
                onBeginEdit();
                setOpen((o) => ({ ...o, [b]: !o[b] }));
              }}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-2"
            >
              <span
                className={`text-[11px] font-bold text-zinc-500 transition-transform ${
                  isOpen ? "rotate-90" : ""
                }`}
              >
                ▶
              </span>
              <span className="flex-1 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                {BUS_LABEL[b]} FX
              </span>
            </button>
            {isOpen && (
              <div className="mt-2 space-y-2">
                <DuckRoleRow
                  value={mixer.busRole[b]}
                  onChange={(r) => {
                    onBeginEdit();
                    onPatchMixer({ busRole: { ...mixer.busRole, [b]: r } });
                  }}
                  onBeginEdit={onBeginEdit}
                />
                <FxChainEditor
                  fx={mixer.busFx[b]}
                  onChange={(next) => onPatchMixer({ busFx: { ...mixer.busFx, [b]: next } })}
                  onBeginEdit={onBeginEdit}
                />
              </div>
            )}
          </div>
        );
      })}

      {/* Auto-ducking */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Auto-ducking
          </span>
          <button
            type="button"
            onClick={() => {
              onBeginEdit();
              onPatchMixer({ ducking: { ...ducking, enabled: !ducking.enabled } });
            }}
            aria-pressed={ducking.enabled}
            title={ducking.enabled ? "Disable auto-ducking" : "Enable auto-ducking"}
            className={toggleBtn(ducking.enabled)}
          >
            {ducking.enabled ? "On" : "Off"}
          </button>
        </div>
        {ducking.enabled && (
          <div className="mt-2 space-y-1.5">
            <FxSlider
              label="Amount (dB)"
              min={0}
              max={20}
              step={0.5}
              value={ducking.amountDb}
              onBeginEdit={onBeginEdit}
              onChange={(v) => onPatchMixer({ ducking: { ...ducking, amountDb: v } })}
            />
            <FxSlider
              label="Attack (s)"
              min={0.01}
              max={1}
              step={0.01}
              value={ducking.attack}
              onBeginEdit={onBeginEdit}
              onChange={(v) => onPatchMixer({ ducking: { ...ducking, attack: v } })}
            />
            <FxSlider
              label="Release (s)"
              min={0.05}
              max={2}
              step={0.05}
              value={ducking.release}
              onBeginEdit={onBeginEdit}
              onChange={(v) => onPatchMixer({ ducking: { ...ducking, release: v } })}
            />
          </div>
        )}
      </div>

      {/* Master limiter */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
            Master limiter
          </span>
          <button
            type="button"
            onClick={() => {
              onBeginEdit();
              onPatchMixer({ limiter: { ...limiter, enabled: !limiter.enabled } });
            }}
            aria-pressed={limiter.enabled}
            title={limiter.enabled ? "Disable master limiter" : "Enable master limiter"}
            className={toggleBtn(limiter.enabled)}
          >
            {limiter.enabled ? "On" : "Off"}
          </button>
        </div>
        {limiter.enabled && (
          <div className="mt-2">
            <FxSlider
              label="Threshold (dB)"
              min={-20}
              max={0}
              step={0.5}
              value={limiter.threshold}
              onBeginEdit={onBeginEdit}
              onChange={(v) => onPatchMixer({ limiter: { ...limiter, threshold: v } })}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function FxSlider({
  label,
  min,
  max,
  step,
  value,
  onChange,
  onBeginEdit,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  onBeginEdit: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 truncate text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
        {label}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={onBeginEdit}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-blue-600"
      />
      <span className="w-10 shrink-0 text-right font-mono text-[11px] text-zinc-300">
        {formatVal(value, step)}
      </span>
    </div>
  );
}
