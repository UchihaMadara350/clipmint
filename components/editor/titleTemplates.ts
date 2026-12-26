/**
 * Title / intro template presets for the ClipMint editor.
 *
 * Each preset describes a fully-configured text clip (motion + TextData).
 * titlePresetClip() is pure and DOM-free, so presets are unit-tested and
 * render identically in the interactive preview and the offline export path
 * (both go through VideoEngine.drawTextClip).
 */
import type { Clip, TextData, TrackId } from "./types";
import { uid } from "./types";
import { makeTextClip } from "./engine";

export interface TitlePreset {
  id: string;
  name: string;
  blurb: string;
  /** Suggested clip length, seconds. */
  duration: number;
  /** Timeline track for the new clip. */
  track: TrackId;
  posX: number;
  posY: number;
  scale: number;
  text: TextData;
  clipName: string;
}

function baseText(patch: Partial<TextData>): TextData {
  return {
    text: "Your title",
    font: "Inter, system-ui, sans-serif",
    size: 64,
    color: "#ffffff",
    bgEnabled: false,
    bg: "rgba(0,0,0,0.55)",
    align: "center",
    fadeIn: 0.4,
    fadeOut: 0.4,
    anim: "fade",
    ...patch,
  };
}

export const TITLE_PRESETS: TitlePreset[] = [
  {
    id: "lower-third",
    name: "Lower Third",
    blurb: "Name bar sliding in from the left",
    duration: 4,
    track: "V2",
    posX: 22,
    posY: 78,
    scale: 100,
    clipName: "Lower Third",
    text: baseText({
      text: "Jane Smith\nDirector of Photography",
      font: "Inter, system-ui, sans-serif",
      size: 40,
      align: "left",
      bgEnabled: true,
      bg: "rgba(8,10,14,0.72)",
      anim: "slide-in",
      fadeIn: 0,
      fadeOut: 0.5,
    }),
  },
  {
    id: "typewriter",
    name: "Typewriter",
    blurb: "Characters reveal one by one",
    duration: 5,
    track: "V2",
    posX: 50,
    posY: 50,
    scale: 100,
    clipName: "Typewriter Title",
    text: baseText({
      text: "It was a quiet morning...",
      font: "Courier New, monospace",
      size: 52,
      anim: "typewriter",
      fadeIn: 0,
      fadeOut: 0.6,
    }),
  },
  {
    id: "cinematic",
    name: "Cinematic Title",
    blurb: "Slow drift with soft fades — title-card feel",
    duration: 5,
    track: "V3",
    posX: 50,
    posY: 50,
    scale: 100,
    clipName: "Cinematic Title",
    text: baseText({
      text: "THE LAST LIGHT",
      font: "Georgia, serif",
      size: 96,
      anim: "cinematic",
      fadeIn: 0,
      fadeOut: 0,
    }),
  },
  {
    id: "slide-in",
    name: "Slide In",
    blurb: "Bold title sweeping in from the side",
    duration: 3.5,
    track: "V2",
    posX: 50,
    posY: 42,
    scale: 100,
    clipName: "Slide-In Title",
    text: baseText({
      text: "BIG ANNOUNCEMENT",
      size: 84,
      anim: "slide-in",
      fadeIn: 0,
      fadeOut: 0.4,
    }),
  },
  {
    id: "fade-up-quote",
    name: "Fade-Up Quote",
    blurb: "Quote rising gently into frame",
    duration: 5,
    track: "V2",
    posX: 50,
    posY: 55,
    scale: 100,
    clipName: "Quote",
    text: baseText({
      text: "\u201CStories are the shortest distance\nbetween two people.\u201D",
      font: "Georgia, serif",
      size: 52,
      anim: "fade-up",
      fadeIn: 0,
      fadeOut: 0.8,
    }),
  },
  {
    id: "bold-banner",
    name: "Bold Banner",
    blurb: "Full-width band with big uppercase text",
    duration: 4,
    track: "V2",
    posX: 50,
    posY: 50,
    scale: 100,
    clipName: "Bold Banner",
    text: baseText({
      text: "SALE ENDS SUNDAY",
      size: 72,
      bgEnabled: true,
      bg: "rgba(178,34,34,0.85)",
      anim: "fade",
      fadeIn: 0.3,
      fadeOut: 0.5,
    }),
  },
  {
    id: "pop-in",
    name: "Pop In",
    blurb: "Springy scale-up entrance",
    duration: 3,
    track: "V2",
    posX: 50,
    posY: 50,
    scale: 100,
    clipName: "Pop Title",
    text: baseText({
      text: "NEW DROP",
      size: 92,
      color: "#ffd166",
      anim: "pop",
      fadeIn: 0,
      fadeOut: 0.4,
    }),
  },
];

/**
 * Build a fully-configured text Clip from a preset id at the given timeline
 * start. Pure except uid(). Throws on unknown preset id.
 */
export function titlePresetClip(
  presetId: string,
  start: number,
  makeId: (p: string) => string = uid,
): Clip {
  const preset = TITLE_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(`Unknown title preset: ${presetId}`);
  const clip = makeTextClip(preset.track, start, makeId);
  clip.name = preset.clipName;
  clip.posX = preset.posX;
  clip.posY = preset.posY;
  clip.scale = preset.scale;
  clip.in = 0;
  clip.out = preset.duration;
  clip.text = { ...preset.text };
  return clip;
}

/**
 * "Add intro": a 5-second animated cinematic title card placed at the very
 * start of the timeline (t = 0), on V3 so it overlays any content there.
 */
export function makeIntroClip(
  makeId: (p: string) => string = uid,
): Clip {
  const clip = titlePresetClip("cinematic", 0, makeId);
  clip.name = "Intro Title";
  clip.out = 5;
  clip.text = { ...(clip.text ?? baseText({})), text: "Your Title" };
  return clip;
}
