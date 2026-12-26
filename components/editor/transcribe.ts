/** Auto-transcription via the Web Speech API (SpeechRecognition). Browser-only. */
import { uid, type TextOverlay } from "./types";

export interface TranscribeControls {
  /** Seek to 0 and start timeline playback. */
  onPlayFromStart: () => void;
  /** Stop timeline playback. */
  onStop: () => void;
  /** Current timeline time in seconds. */
  getTime: () => number;
  /** Total timeline duration in seconds. */
  getTotal: () => number;
}

export function speechRecognitionAvailable(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return !!w.SpeechRecognition || !!w.webkitSpeechRecognition;
}

export interface TranscriptSegment {
  text: string;
  start: number;
  end: number;
}

/**
 * Plays the timeline in real time while the Web Speech API listens through
 * the microphone and timestamps each final result against the playback
 * clock. Browsers expose no way to feed a media stream directly into
 * SpeechRecognition, so this is a listen-while-playing workflow: for best
 * results, play timeline audio through speakers in a quiet room.
 */
export class Transcriber {
  private rec: {
    stop: () => void;
    start: () => void;
    onresult: ((e: unknown) => void) | null;
    onend: (() => void) | null;
    onerror: ((e: unknown) => void) | null;
    continuous: boolean;
    interimResults: boolean;
    lang: string;
  } | null = null;
  private stopped = false;
  private endTimer: number | null = null;
  private running = false;

  get isRunning(): boolean {
    return this.running;
  }

  start(
    controls: TranscribeControls,
    opts: {
      lang?: string;
      onSegment: (seg: TranscriptSegment) => void;
      onInterim: (text: string) => void;
      onError: (msg: string) => void;
      onDone: (segments: TranscriptSegment[]) => void;
    },
  ): void {
    if (this.running) return;
    const w = window as unknown as Record<string, new () => never>;
    const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SR) {
      opts.onError("Speech recognition isn't available in this browser. Try Chrome or Edge on desktop.");
      return;
    }
    const rec = new SR() as unknown as {
      stop: () => void;
      start: () => void;
      onresult: ((e: unknown) => void) | null;
      onend: (() => void) | null;
      onerror: ((e: unknown) => void) | null;
      continuous: boolean;
      interimResults: boolean;
      lang: string;
    };
    this.rec = rec;
    this.stopped = false;
    this.running = true;
    const segments: TranscriptSegment[] = [];
    let segStart = 0;

    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = opts.lang ?? "en-US";

    rec.onresult = (e: unknown) => {
      const ev = e as {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      };
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        const text = r[0]?.transcript?.trim() ?? "";
        if (!text) continue;
        if (r.isFinal) {
          const end = controls.getTime();
          const seg = { text, start: segStart, end: Math.max(end, segStart + 0.4) };
          segments.push(seg);
          opts.onSegment(seg);
          segStart = seg.end;
        } else {
          interim += text + " ";
        }
      }
      opts.onInterim(interim.trim());
    };
    rec.onerror = (e: unknown) => {
      const ev = e as { error?: string };
      const code = ev?.error ?? "unknown";
      if (code === "aborted" || code === "no-speech") return;
      opts.onError(
        code === "not-allowed"
          ? "Microphone access was blocked. Allow the microphone and try again."
          : `Transcription error: ${code}.`,
      );
    };
    rec.onend = () => {
      if (!this.stopped) this.finish(controls, opts, segments, false);
    };

    controls.onPlayFromStart();
    try {
      rec.start();
    } catch {
      this.running = false;
      opts.onError("Could not start speech recognition. Try Chrome or Edge on desktop.");
      return;
    }
    // Auto-stop when the timeline ends.
    this.endTimer = window.setInterval(() => {
      if (this.stopped) return;
      if (controls.getTime() >= controls.getTotal() - 0.05) {
        this.finish(controls, opts, segments, true);
      }
    }, 300);
  }

  private finish(
    controls: TranscribeControls,
    opts: {
      onDone: (segments: TranscriptSegment[]) => void;
    },
    segments: TranscriptSegment[],
    stopRec: boolean,
  ): void {
    this.stopped = true;
    this.running = false;
    if (this.endTimer !== null) {
      window.clearInterval(this.endTimer);
      this.endTimer = null;
    }
    try {
      if (stopRec) this.rec?.stop();
    } catch {
      /* ignore */
    }
    controls.onStop();
    opts.onDone(segments);
  }

  stop(): void {
    if (!this.running) return;
    this.stopped = true;
    this.running = false;
    if (this.endTimer !== null) {
      window.clearInterval(this.endTimer);
      this.endTimer = null;
    }
    try {
      this.rec?.stop();
    } catch {
      /* ignore */
    }
    this.rec = null;
  }
}

/** Build TextOverlays from transcript segments. */
export function segmentsToCaptions(
  segments: TranscriptSegment[],
  position: "top" | "center" | "bottom" = "bottom",
): TextOverlay[] {
  return segments
    .filter((s) => s.text.trim().length > 0)
    .map((s) => ({
      id: uid("ov"),
      text: s.text.trim(),
      start: Math.max(0, s.start),
      end: Math.max(s.start + 0.4, s.end),
      position,
      size: 48,
      color: "#ffffff",
    }));
}
