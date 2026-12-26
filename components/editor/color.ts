/**
 * Pro color-grading math (Lumetri-style wheels + RGB curves).
 * Pure pixel math — no DOM, no canvas — so it is unit-testable.
 * The engine applies the same functions to ImageData in preview and export.
 */

export interface WheelsParams {
  shHue: number;
  shSat: number;
  shLuma: number;
  midHue: number;
  midSat: number;
  midLuma: number;
  hiHue: number;
  hiSat: number;
  hiLuma: number;
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** HSL (h 0–360, s/l 0–100) → RGB 0–255. */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360 / 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;
  if (ss === 0) {
    const v = ll * 255;
    return [v, v, v];
  }
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  const f = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [f(hh + 1 / 3) * 255, f(hh) * 255, f(hh - 1 / 3) * 255];
}

/**
 * Lift/gamma/gain style 3-way grade of one pixel.
 * - Shadows act as lift (additive) on dark pixels.
 * - Midtones act as gamma-ish (multiplicative) on mid pixels.
 * - Highlights act as gain (multiplicative) on bright pixels.
 * Zero saturation/luma in every zone → identity.
 */
export function applyColorWheelsPx(
  r: number,
  g: number,
  b: number,
  p: WheelsParams,
): [number, number, number] {
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const sw = (1 - lum) * (1 - lum);
  const mw = Math.max(0, 1 - Math.pow(2 * lum - 1, 2));
  const hw = lum * lum;

  const zoneTint = (hue: number, sat: number): [number, number, number] => {
    if (sat <= 0) return [0, 0, 0];
    const [tr, tg, tb] = hslToRgb(hue, sat, 50);
    // signed color offset: neutral gray (128) contributes 0
    return [(tr - 128) / 128, (tg - 128) / 128, (tb - 128) / 128];
  };

  // Shadows: lift
  const [sr, sg, sb] = zoneTint(p.shHue, p.shSat);
  const lift = (p.shLuma / 100) * 0.5;
  let rr = r + (sr * 96 * sw) + lift * 255 * sw;
  let gg = g + (sg * 96 * sw) + lift * 255 * sw;
  let bb = b + (sb * 96 * sw) + lift * 255 * sw;

  // Midtones: gamma-ish multiplier
  const [mr, mg, mb] = zoneTint(p.midHue, p.midSat);
  const mGain = (p.midLuma / 100) * 0.75;
  rr *= 1 + mr * 0.5 * mw + mGain * mw;
  gg *= 1 + mg * 0.5 * mw + mGain * mw;
  bb *= 1 + mb * 0.5 * mw + mGain * mw;

  // Highlights: gain
  const [hr, hg, hb] = zoneTint(p.hiHue, p.hiSat);
  const hGain = (p.hiLuma / 100) * 0.9;
  rr *= 1 + hr * 0.6 * hw + hGain * hw;
  gg *= 1 + hg * 0.6 * hw + hGain * hw;
  bb *= 1 + hb * 0.6 * hw + hGain * hw;

  return [clamp255(rr), clamp255(gg), clamp255(bb)];
}

/** Curve control points, normalized 0..1. */
export type CurvePt = [number, number];

/** Monotone cubic (PCHIP-lite via linear) 256-entry LUT from control points. */
export function buildCurveLut(points: CurvePt[]): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  const pts = [...points]
    .map(([x, y]) => [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))] as CurvePt)
    .sort((a, b) => a[0] - b[0]);
  if (pts.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  let j = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    while (j < pts.length - 2 && x > pts[j + 1][0]) j++;
    const [x0, y0] = pts[j];
    const [x1, y1] = pts[j + 1] ?? pts[j];
    let y: number;
    if (x <= x0) y = y0;
    else if (x >= x1) y = y1;
    else y = y0 + ((y1 - y0) * (x - x0)) / Math.max(1e-6, x1 - x0);
    lut[i] = Math.round(Math.max(0, Math.min(1, y)) * 255);
  }
  return lut;
}

/** Apply master + per-channel LUTs to one pixel. */
export function applyCurvesPx(
  r: number,
  g: number,
  b: number,
  master: Uint8ClampedArray,
  rl: Uint8ClampedArray,
  gl: Uint8ClampedArray,
  bl: Uint8ClampedArray,
): [number, number, number] {
  const i0 = Math.max(0, Math.min(255, Math.round(r)));
  const i1 = Math.max(0, Math.min(255, Math.round(g)));
  const i2 = Math.max(0, Math.min(255, Math.round(b)));
  return [
    rl[master[i0]],
    gl[master[i1]],
    bl[master[i2]],
  ];
}

export const DEFAULT_CURVE_POINTS: CurvePt[] = [
  [0, 0],
  [1, 1],
];
