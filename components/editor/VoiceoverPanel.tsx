"use client";

import { useCallback, useEffect, useState } from "react";
import type { Asset, TrackId } from "./types";
import { loadAsset } from "./media";
import {
  VOICEOVER_LANGS,
  micErrorMessage,
  pickVoice,
  pickVoiceMime,
  sanitizeVoiceoverSettings,
  type VoiceShape,
  type VoiceoverCue,
  type VoiceoverSettings,
} from "./voiceover";

/** Speak once via SpeechSynthesis. Resolves on utterance end. */
export function speakVoiceover(
  settings: VoiceoverSettings,
  voices: VoiceShape[],
): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const synth = window.speechSynthesis;
      const u = new SpeechSynthesisUtterance(settings.text);
      const v = pickVoice(voices, settings.lang, settings.voiceURI);
      if (v) {
        const real = synth
          .getVoices()
          .find((x) => x.voiceURI === v.voiceURI);
        if (real) u.voice = real;
      }
      u.lang = settings.lang;
      u.rate = settings.rate;
      u.pitch = settings.pitch;
      u.onend = () => resolve();
      u.onerror = (ev) =>
        reject(new Error(`Speech failed (${ev.error || "unknown error"}).`));
      synth.cancel();
      synth.speak(u);
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

interface VoiceoverPanelProps {
  getPlayheadTime: () => number;
  onCommitVoiceover: (asset: Asset, atTime: number, track: TrackId) => void;
  cues: VoiceoverCue[];
  onAddCue: (start: number, settings: VoiceoverSettings) => void;
  onRemoveCue: (id: string) => void;
  onNotice: (msg: string) => void;
}

const sel =
  "rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500";
const labelClass =
  "mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500";

type MicState = "unknown" | "granted" | "denied";

/**
 * AI voiceover: text → speech → timeline audio clip.
 *
 * PRIMARY PATH — "Speak & capture": the voice plays aloud while the
 * microphone records it, producing a genuine audio asset + timeline clip
 * (set as dialogue for auto-ducking). It previews, mixes and exports like
 * any recorded audio.
 *
 * FALLBACK (mic denied / unavailable) — preview-only scheduled TTS: cues
 * that speak at a timeline time during interactive preview only, clearly
 * labeled. Cues never enter the timeline or the export path.
 */
export default function VoiceoverPanel({
  getPlayheadTime,
  onCommitVoiceover,
  cues,
  onAddCue,
  onRemoveCue,
  onNotice,
}: VoiceoverPanelProps) {
  const [text, setText] = useState("");
  const [voices, setVoices] = useState<VoiceShape[]>([]);
  const [voiceURI, setVoiceURI] = useState<string>("");
  const [lang, setLang] = useState<string>("en-US");
  const [rate, setRate] = useState(1);
  const [pitch, setPitch] = useState(1);
  const [track, setTrack] = useState<TrackId>("A1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [micState, setMicState] = useState<MicState>("unknown");

  const ttsSupported =
    typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    if (!ttsSupported) return;
    const load = () => {
      setVoices(
        window.speechSynthesis.getVoices().map((v) => ({
          voiceURI: v.voiceURI,
          name: v.name,
          lang: v.lang,
        })),
      );
    };
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () =>
      window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, [ttsSupported]);

  const settings = useCallback(
    (): VoiceoverSettings =>
      sanitizeVoiceoverSettings({
        text,
        voiceURI: voiceURI || null,
        lang,
        rate,
        pitch,
      }),
    [text, voiceURI, lang, rate, pitch],
  );

  const requireText = (): VoiceoverSettings | null => {
    const s = settings();
    if (!s.text) {
      setError("Type the script first.");
      return null;
    }
    return s;
  };

  /** Primary path: speak aloud while the mic records into a real clip. */
  const speakAndCapture = useCallback(async () => {
    const s = requireText();
    if (!s) return;
    if (!ttsSupported) {
      setError("Speech synthesis isn't available in this browser.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicState("denied");
      setError(micErrorMessage("NotFoundError"));
      return;
    }
    setBusy(true);
    setError(null);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setMicState("granted");
      const mime = pickVoiceMime((m) => {
        try {
          return MediaRecorder.isTypeSupported(m);
        } catch {
          return false;
        }
      });
      const rec = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      const stopped = new Promise<void>((res) => {
        rec.onstop = () => res();
      });
      rec.start();
      await speakVoiceover(s, voices);
      // Small tail so the last syllable isn't clipped.
      await new Promise((r) => setTimeout(r, 400));
      rec.stop();
      await stopped;
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      if (blob.size < 500)
        throw new Error(
          "The recording came back empty — check the microphone is working and not muted.",
        );
      const file = new File([blob], `voiceover-${Date.now()}.webm`, {
        type: blob.type || "audio/webm",
      });
      const asset = await loadAsset(file);
      onCommitVoiceover(asset, getPlayheadTime(), track);
      onNotice("Voiceover added to the timeline as a real audio clip.");
    } catch (e) {
      const name =
        e instanceof DOMException
          ? e.name
          : e instanceof Error && e.name
            ? e.name
            : "";
      if (
        name === "NotAllowedError" ||
        name === "NotFoundError" ||
        name === "NotReadableError" ||
        name === "SecurityError"
      ) {
        setMicState("denied");
        setError(micErrorMessage(name));
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (stream) for (const t of stream.getTracks()) t.stop();
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, voiceURI, lang, rate, pitch, track, voices, ttsSupported]);

  const previewNow = useCallback(async () => {
    const s = requireText();
    if (!s || !ttsSupported) return;
    setError(null);
    try {
      await speakVoiceover(s, voices);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, voiceURI, lang, rate, pitch, voices, ttsSupported]);

  const addCue = useCallback(() => {
    const s = requireText();
    if (!s) return;
    onAddCue(getPlayheadTime(), s);
    onNotice("Preview cue added — speaks during preview only, never in exports.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, voiceURI, lang, rate, pitch]);

  const voiceOptions = voices.filter((v) =>
    v.lang.toLowerCase().startsWith(lang.split("-")[0].toLowerCase()),
  );

  return (
    <div className="scrollbar-thin flex h-full flex-col gap-4 overflow-y-auto">
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          AI Voiceover
        </h3>
        {!ttsSupported ? (
          <p className="text-[11px] leading-relaxed text-amber-300">
            Speech synthesis isn&apos;t available in this browser — voiceover
            needs Chrome or Edge on desktop.
          </p>
        ) : (
          <>
            <label className="block">
              <span className={labelClass}>Script</span>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="Type what the voice should say…"
                className="w-full resize-y rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-blue-500"
              />
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="block">
                <span className={labelClass}>Language</span>
                <select
                  value={lang}
                  onChange={(e) => {
                    setLang(e.target.value);
                    setVoiceURI("");
                  }}
                  className={`${sel} w-full`}
                >
                  {VOICEOVER_LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Voice</span>
                <select
                  value={voiceURI}
                  onChange={(e) => setVoiceURI(e.target.value)}
                  className={`${sel} w-full`}
                >
                  <option value="">Auto (best match)</option>
                  {voiceOptions.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Rate — {rate.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                  className="w-full accent-blue-600"
                  aria-label="Speech rate"
                />
              </label>
              <label className="block">
                <span className={labelClass}>Pitch — {pitch.toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={pitch}
                  onChange={(e) => setPitch(Number(e.target.value))}
                  className="w-full accent-blue-600"
                  aria-label="Speech pitch"
                />
              </label>
            </div>
            <div className="mt-2">
              <span className={labelClass}>Timeline track</span>
              <div className="flex gap-2">
                {(["A1", "A2"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTrack(t)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                      track === t
                        ? "bg-blue-600 text-white"
                        : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void speakAndCapture()}
              disabled={busy || !text.trim()}
              className="mt-3 w-full rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
            >
              {busy ? "Speaking & recording…" : "Speak & capture to timeline"}
            </button>
            <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-500">
              Plays the voice aloud and records it with your microphone into a
              real audio clip on {track} (marked as dialogue for auto-ducking).
              Find a quiet spot — it exports exactly like any recorded audio.
            </p>

            {/* Fallback path: preview-only TTS when the mic is unavailable. */}
            {(micState === "denied" || micState === "unknown") && (
              <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
                <p className="text-[11px] font-bold text-zinc-200">
                  Preview-only voiceover
                </p>
                <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
                  {micState === "denied"
                    ? "No microphone access — these options only play sound during preview. They are never added to the timeline and never appear in exports."
                    : "Haven't tried the microphone yet — these options only play sound during preview and never appear in exports."}
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void previewNow()}
                    disabled={busy || !text.trim()}
                    className="flex-1 rounded-lg bg-zinc-800 px-3 py-2 text-xs font-bold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
                  >
                    Preview voice now
                  </button>
                  <button
                    type="button"
                    onClick={addCue}
                    disabled={busy || !text.trim()}
                    className="flex-1 rounded-lg bg-zinc-800 px-3 py-2 text-xs font-bold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
                  >
                    Add preview cue at playhead
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p className="mt-2 rounded-lg border border-amber-700/50 bg-amber-900/20 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-300">
                {error}
              </p>
            )}
          </>
        )}
      </section>

      {cues.length > 0 && (
        <section>
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Preview cues — never in exports
          </h3>
          <ul className="space-y-1.5">
            {cues.map((c) => (
              <li
                key={c.id}
                className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-zinc-200">
                    {c.text}
                  </span>
                  <span className="block text-[10px] tabular-nums text-zinc-500">
                    at {c.start.toFixed(2)}s · preview only
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveCue(c.id)}
                  className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
                  aria-label="Remove preview cue"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
