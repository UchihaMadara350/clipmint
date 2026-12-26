/** Cinematic Looks — one-click color presets implemented as effect stacks. */
import type { EffectInstance, EffectType } from "./types";
import { makeEffect, uid } from "./types";

export interface LookDef {
  id: string;
  name: string;
  description: string;
  /** CSS gradient approximating the look for the browser swatch. */
  swatch: string;
  effects: { type: EffectType; params: Record<string, number> }[];
}

export const LOOKS: LookDef[] = [
  {
    id: "teal-orange",
    name: "Teal & Orange",
    description: "Blockbuster contrast — cool shadows, warm skin tones.",
    swatch: "linear-gradient(135deg, #0e3a45 0%, #1d6a75 45%, #c97b2d 100%)",
    effects: [
      { type: "temperature", params: { temperature: -32, tint: 12 } },
      { type: "saturation", params: { saturation: 128 } },
      { type: "brightness-contrast", params: { brightness: -4, contrast: 22 } },
    ],
  },
  {
    id: "noir",
    name: "Noir",
    description: "High-contrast black and white with a heavy vignette.",
    swatch: "linear-gradient(135deg, #000 0%, #4a4a4a 55%, #d8d8d8 100%)",
    effects: [
      { type: "grayscale", params: { amount: 100 } },
      { type: "brightness-contrast", params: { brightness: -6, contrast: 34 } },
      { type: "vignette", params: { amount: 72 } },
    ],
  },
  {
    id: "warm-vintage",
    name: "Warm Vintage",
    description: "Faded film warmth with soft lifted blacks.",
    swatch: "linear-gradient(135deg, #5a3a1e 0%, #b98a4a 50%, #f0d9a8 100%)",
    effects: [
      { type: "sepia", params: { amount: 42 } },
      { type: "temperature", params: { temperature: 38, tint: 0 } },
      { type: "brightness-contrast", params: { brightness: 8, contrast: -14 } },
      { type: "vignette", params: { amount: 38 } },
    ],
  },
  {
    id: "cold-blue",
    name: "Cold Blue",
    description: "Icy thriller grade — desaturated steel blues.",
    swatch: "linear-gradient(135deg, #0a1628 0%, #274b6d 55%, #9db8d2 100%)",
    effects: [
      { type: "temperature", params: { temperature: -58, tint: -8 } },
      { type: "saturation", params: { saturation: 82 } },
      { type: "brightness-contrast", params: { brightness: -5, contrast: 16 } },
    ],
  },
  {
    id: "golden-hour",
    name: "Golden Hour",
    description: "Sunset glow — warm highlights, rich saturation.",
    swatch: "linear-gradient(135deg, #7a3c10 0%, #e09a35 55%, #ffe9b0 100%)",
    effects: [
      { type: "temperature", params: { temperature: 52, tint: 6 } },
      { type: "saturation", params: { saturation: 122 } },
      { type: "brightness-contrast", params: { brightness: 6, contrast: 10 } },
    ],
  },
  {
    id: "faded-film",
    name: "Faded Film",
    description: "Matte indie look — crushed contrast, muted color.",
    swatch: "linear-gradient(135deg, #3d3a35 0%, #8a8178 55%, #cfc8bd 100%)",
    effects: [
      { type: "brightness-contrast", params: { brightness: 12, contrast: -26 } },
      { type: "saturation", params: { saturation: 68 } },
    ],
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk",
    description: "Neon magenta-cyan split tone for night footage.",
    swatch: "linear-gradient(135deg, #ff2d78 0%, #7a1e5a 50%, #00e5ff 100%)",
    effects: [
      { type: "temperature", params: { temperature: -18, tint: 44 } },
      { type: "saturation", params: { saturation: 145 } },
      { type: "brightness-contrast", params: { brightness: -8, contrast: 20 } },
    ],
  },
  {
    id: "clean",
    name: "Clean",
    description: "Neutral reset — removes any look.",
    swatch: "linear-gradient(135deg, #232326 0%, #6b6b70 55%, #e8e8ea 100%)",
    effects: [],
  },
];

/** Build real EffectInstances from a look (fresh ids). */
export function makeLookEffects(look: LookDef): EffectInstance[] {
  return look.effects.map((e) => {
    const inst = makeEffect(e.type);
    return { ...inst, id: uid("fx"), params: { ...inst.params, ...e.params } };
  });
}
