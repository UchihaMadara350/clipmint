/**
 * AI voiceover (text-to-speech) helpers for the ClipMint editor.
 *
 * Two paths:
 *  1. PRIMARY — "speak & capture": the text is spoken aloud via
 *     SpeechSynthesis while the microphone (getUserMedia) records it into a
 *     genuine audio asset + timeline clip. That clip is real timeline media:
 *     it previews, mixes, and exports exactly like any recorded audio.
 *  2. FALLBACK (mic denied/unavailable) — preview-only scheduled TTS: cues
 *     that speak at a timeline time during interactive preview only, clearly
 *     labeled preview-only. They never touch the export path.
 *
 * The functions here are pure and DOM-free (unit-tested in tests/editor6.ts).
 * All browser APIs (speechSynthesis, getUserMedia, MediaRecorder) live in
 * VoiceoverPanel.tsx.
 */

export interface VoiceShape {
  voiceURI: string;
  name: string;
  lang: string;
}

export interface VoiceoverSettings {
  text: string;
  voiceURI: string | null;
  lang: string;
  /** 0.5 – 2 */
  rate: number;
  /** 0 – 2 */
  pitch: number;
}

export interface VoiceoverCue {
  id: string;
  /** Timeline time, seconds, when the cue speaks during preview. */
  start: number;
  text: string;
  settings: VoiceoverSettings;
}

/** Common languages offered in the voiceover panel. */
export const VOICEOVER_LANGS = [
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "en-IN", label: "English (India)" },
  { code: "hi-IN", label: "Hindi" },
  { code: "es-ES", label: "Spanish" },
  { code: "fr-FR", label: "French" },
  { code: "de-DE", label: "German" },
  { code: "pt-BR", label: "Portuguese (BR)" },
] as const;

/** Clamp rate/pitch/trim text into a valid settings object. Pure. */
export function sanitizeVoiceoverSettings(s: {
  text: string;
  voiceURI?: string | null;
  lang?: string;
  rate?: number;
  pitch?: number;
}): VoiceoverSettings {
  return {
    text: s.text.trim().slice(0, 2000),
    voiceURI: s.voiceURI ?? null,
    lang: s.lang ?? "en-US",
    rate: Math.max(0.5, Math.min(2, s.rate ?? 1)),
    pitch: Math.max(0, Math.min(2, s.pitch ?? 1)),
  };
}

/**
 * Pick the best matching voice: exact voiceURI first, then the first voice
 * whose lang starts with the requested language prefix, else null. Pure.
 */
export function pickVoice(
  voices: VoiceShape[],
  lang: string,
  voiceURI: string | null,
): VoiceShape | null {
  if (voiceURI) {
    const exact = voices.find((v) => v.voiceURI === voiceURI);
    if (exact) return exact;
  }
  const prefix = lang.split("-")[0].toLowerCase();
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ?? null
  );
}

/** Build a preview-only cue. Pure. */
export function makeVoiceoverCue(
  id: string,
  start: number,
  settings: VoiceoverSettings,
): VoiceoverCue {
  return {
    id,
    start: Math.max(0, start),
    text: settings.text,
    settings: { ...settings },
  };
}

/**
 * Should a preview-only cue fire right now? Pure predicate used by the
 * Editor's playback loop: fires once per play session when the playhead
 * reaches (or passes) the cue's start while playing.
 */
export function cueShouldFire(
  cue: VoiceoverCue,
  playhead: number,
  playing: boolean,
  alreadyFiredThisSession: boolean,
): boolean {
  if (!playing || alreadyFiredThisSession) return false;
  return playhead >= cue.start;
}

/** Human message for a getUserMedia failure name. Pure. */
export function micErrorMessage(name: string): string {
  switch (name) {
    case "NotAllowedError":
      return "Microphone access was denied. You can still use preview-only voiceover below — it speaks during preview but is never added to the timeline or exports.";
    case "NotFoundError":
      return "No microphone was found on this device. Preview-only voiceover is still available below.";
    case "NotReadableError":
      return "The microphone is busy in another app. Close it and try again, or use preview-only voiceover below.";
    default:
      return "Could not access the microphone. Preview-only voiceover is still available below.";
  }
}

/** Preferred MediaRecorder mime types for voice capture, in order. */
export const VOICE_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
];

/** Pick the first supported mime type. Pure given a support probe. */
export function pickVoiceMime(
  isSupported: (mime: string) => boolean,
): string {
  for (const m of VOICE_MIME_CANDIDATES) {
    try {
      if (isSupported(m)) return m;
    } catch {
      /* ignore */
    }
  }
  return "";
}
