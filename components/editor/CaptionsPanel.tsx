"use client";

import { useRef, useState } from "react";
import type { OverlayPosition, TextOverlay } from "./types";
import { uid } from "./types";
import { downloadSRT } from "./captions";
import {
  Transcriber,
  segmentsToCaptions,
  speechRecognitionAvailable,
  type TranscribeControls,
  type TranscriptSegment,
} from "./transcribe";

interface CaptionsPanelProps {
  overlays: TextOverlay[];
  total: number;
  playhead: number;
  projectName: string;
  onAddOverlay: (o: TextOverlay) => void;
  onDeleteOverlay: (id: string) => void;
  onPatchOverlay: (id: string, patch: Partial<TextOverlay>) => void;
  onImportCaptions: (list: TextOverlay[]) => void;
  transcribe: TranscribeControls;
}

const labelClass = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-zinc-400";
const numClass =
  "w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-none focus:border-blue-500";

export default function CaptionsPanel({
  overlays,
  total,
  playhead,
  projectName,
  onAddOverlay,
  onDeleteOverlay,
  onPatchOverlay,
  onImportCaptions,
  transcribe,
}: CaptionsPanelProps) {
  const [text, setText] = useState("");
  const [position, setPosition] = useState<OverlayPosition>("bottom");
  const [size, setSize] = useState("48");
  const [color, setColor] = useState("#ffffff");
  const [showModal, setShowModal] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [interim, setInterim] = useState("");
  const [segCount, setSegCount] = useState(0);
  const [tError, setTError] = useState<string | null>(null);
  const [lang, setLang] = useState("en-US");
  const transcriberRef = useRef<Transcriber | null>(null);
  const segmentsRef = useRef<TranscriptSegment[]>([]);

  const add = () => {
    const t = text.trim();
    if (!t) return;
    const s = Math.max(0, Math.min(total, playhead));
    const e = Math.min(Math.max(total, s + 0.2), s + 3);
    onAddOverlay({
      id: uid("ov"),
      text: t,
      start: s,
      end: e,
      position,
      size: Math.max(12, Math.min(160, parseInt(size, 10) || 48)),
      color,
    });
    setText("");
  };

  const beginTranscribe = () => {
    if (total <= 0) {
      setTError("Add clips to the timeline first.");
      return;
    }
    setTError(null);
    setSegCount(0);
    setInterim("");
    segmentsRef.current = [];
    const tr = new Transcriber();
    transcriberRef.current = tr;
    setTranscribing(true);
    tr.start(transcribe, {
      lang,
      onSegment: (seg) => {
        segmentsRef.current.push(seg);
        setSegCount((c) => c + 1);
      },
      onInterim: setInterim,
      onError: (msg) => {
        setTError(msg);
        setTranscribing(false);
      },
      onDone: (segments: TranscriptSegment[]) => {
        setTranscribing(false);
        setShowModal(false);
        const all = segments.length > 0 ? segments : segmentsRef.current;
        const caps = segmentsToCaptions(all, "bottom");
        if (caps.length > 0) onImportCaptions(caps);
      },
    });
  };

  const stopTranscribe = () => {
    transcriberRef.current?.stop();
    transcriberRef.current = null;
    setTranscribing(false);
    transcribe.onStop();
    setShowModal(false);
    const caps = segmentsToCaptions(segmentsRef.current, "bottom");
    if (caps.length > 0) onImportCaptions(caps);
  };

  const sorted = [...overlays].sort((a, b) => a.start - b.start);
  const srAvailable = speechRecognitionAvailable();

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
        <div>
          <span className={labelClass}>Caption text</span>
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add();
            }}
            placeholder="Type and press Enter…"
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-blue-500"
          />
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <span className={labelClass}>Position</span>
            <select
              value={position}
              onChange={(e) => setPosition(e.target.value as OverlayPosition)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-blue-500"
            >
              <option value="top">Top</option>
              <option value="center">Center</option>
              <option value="bottom">Bottom</option>
            </select>
          </div>
          <div className="flex-1">
            <span className={labelClass}>Size</span>
            <input type="number" min="12" max="160" value={size} onChange={(e) => setSize(e.target.value)} className={numClass} />
          </div>
          <div>
            <span className={labelClass}>Color</span>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-9 w-12 cursor-pointer rounded-md border border-zinc-700 bg-zinc-900"
              aria-label="Caption color"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={add}
          disabled={!text.trim()}
          title="Adds a 3s caption at the playhead"
          className="w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-40"
        >
          Add caption at playhead
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setShowModal(true)}
            title="Transcribe timeline audio into captions"
            className="flex-1 rounded-lg bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700"
          >
            Auto-transcribe
          </button>
          <button
            type="button"
            onClick={() => downloadSRT(overlays, projectName)}
            disabled={overlays.length === 0}
            title="Download captions as SubRip (.srt)"
            className="flex-1 rounded-lg bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
          >
            Download .srt
          </button>
        </div>
      </div>

      <div className="scrollbar-thin mt-3 flex-1 space-y-2 overflow-y-auto">
        {overlays.length === 0 && <p className="text-xs text-zinc-500">No captions yet.</p>}
        {sorted.map((o) => (
          <div key={o.id} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-2">
            <div className="flex items-center gap-2">
              <span className="h-4 w-4 shrink-0 rounded-sm border border-zinc-600" style={{ backgroundColor: o.color }} aria-hidden />
              <input
                value={o.text}
                onChange={(e) => onPatchOverlay(o.id, { text: e.target.value })}
                className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium text-zinc-100 outline-none hover:border-zinc-700 focus:border-blue-500"
                aria-label="Caption text"
              />
              <button
                type="button"
                onClick={() => onDeleteOverlay(o.id)}
                className="rounded-md px-1.5 py-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
                aria-label={`Delete caption "${o.text}"`}
              >
                ×
              </button>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <label className="flex flex-1 items-center gap-1 text-[10px] text-zinc-500">
                Start
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={Number(o.start.toFixed(2))}
                  onChange={(e) =>
                    onPatchOverlay(o.id, {
                      start: Math.max(0, parseFloat(e.target.value) || 0),
                    })
                  }
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[11px] tabular-nums text-zinc-100 outline-none focus:border-blue-500"
                  aria-label="Caption start seconds"
                />
              </label>
              <label className="flex flex-1 items-center gap-1 text-[10px] text-zinc-500">
                End
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={Number(o.end.toFixed(2))}
                  onChange={(e) =>
                    onPatchOverlay(o.id, {
                      end: Math.max(0.2, parseFloat(e.target.value) || 0),
                    })
                  }
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[11px] tabular-nums text-zinc-100 outline-none focus:border-blue-500"
                  aria-label="Caption end seconds"
                />
              </label>
              <select
                value={o.position}
                onChange={(e) => onPatchOverlay(o.id, { position: e.target.value as OverlayPosition })}
                className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-100 outline-none focus:border-blue-500"
                aria-label="Caption position"
              >
                <option value="top">Top</option>
                <option value="center">Center</option>
                <option value="bottom">Bottom</option>
              </select>
            </div>
          </div>
        ))}
      </div>

      {/* auto-transcribe modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => { if (!transcribing) setShowModal(false); }}>
          <div className="w-full max-w-md rounded-2xl border border-zinc-700 bg-[#1e1e21] p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Auto-transcribe">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Auto-transcribe</h3>
              {!transcribing && (
                <button type="button" onClick={() => setShowModal(false)} className="rounded px-2 py-1 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="Close">×</button>
              )}
            </div>
            {!srAvailable ? (
              <p className="text-xs leading-relaxed text-red-300">
                Speech recognition isn't available in this browser. Auto-transcribe
                needs Chrome or Edge on desktop.
              </p>
            ) : !transcribing ? (
              <>
                <p className="mb-3 text-xs leading-relaxed text-zinc-400">
                  Plays your timeline from the start while the Web Speech API
                  listens through your <span className="font-semibold text-zinc-200">microphone</span> and
                  timestamps each line. For best results, play audio through
                  speakers in a quiet room. Browsers can't transcribe a file
                  directly — this is a listen-while-playing workflow.
                </p>
                <label className="mb-3 block">
                  <span className={labelClass}>Language</span>
                  <select value={lang} onChange={(e) => setLang(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-blue-500">
                    <option value="en-US">English (US)</option>
                    <option value="en-IN">English (India)</option>
                    <option value="en-GB">English (UK)</option>
                    <option value="hi-IN">Hindi</option>
                    <option value="es-ES">Spanish</option>
                    <option value="fr-FR">French</option>
                    <option value="de-DE">German</option>
                    <option value="pt-BR">Portuguese (Brazil)</option>
                  </select>
                </label>
                {tError && <p className="mb-3 text-xs text-red-300">{tError}</p>}
                <button
                  type="button"
                  onClick={beginTranscribe}
                  className="w-full rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-blue-500"
                >
                  Start transcribing
                </button>
              </>
            ) : (
              <>
                <div className="mb-2 flex items-center gap-2">
                  <span className="relative flex h-3 w-3">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60" />
                    <span className="relative inline-flex h-3 w-3 rounded-full bg-red-500" />
                  </span>
                  <p className="text-xs font-semibold text-zinc-200">
                    Listening… {segCount} line{segCount === 1 ? "" : "s"} captured
                  </p>
                </div>
                {interim && (
                  <p className="mb-3 min-h-10 rounded-lg bg-zinc-900 p-2 text-xs italic text-zinc-400">
                    {interim}
                  </p>
                )}
                {tError && <p className="mb-3 text-xs text-red-300">{tError}</p>}
                <button
                  type="button"
                  onClick={stopTranscribe}
                  className="w-full rounded-lg bg-red-700 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-red-600"
                >
                  Stop and keep captions
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
