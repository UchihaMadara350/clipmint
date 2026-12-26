/** Easing + bezier math for keyframe interpolation. DOM-free, unit-testable. */

export type EaseMode =
  | "linear"
  | "hold"
  | "ease-in"
  | "ease-out"
  | "ease-in-out"
  | "bezier";

export const EASE_MODES: { id: EaseMode; label: string }[] = [
  { id: "linear", label: "Linear" },
  { id: "ease-in", label: "Ease In" },
  { id: "ease-out", label: "Ease Out" },
  { id: "ease-in-out", label: "Ease In-Out" },
  { id: "bezier", label: "Bezier" },
  { id: "hold", label: "Hold" },
];

/** x(t) of the cubic bezier with P0=(0,0), P1=(c1,0), P2=(c2,1), P3=(1,1). */
function bezierX(t: number, c1: number, c2: number): number {
  const u = 1 - t;
  return 3 * c1 * u * u * t + 3 * c2 * u * t * t + t * t * t;
}

/** dx/dt of the same curve. */
function bezierDX(t: number, c1: number, c2: number): number {
  const u = 1 - t;
  return (
    3 * c1 * (u * u - 2 * u * t) + 3 * c2 * (2 * u * t - t * t) + 3 * t * t
  );
}

/** y(t) of the same curve. */
function bezierY(t: number): number {
  const u = 1 - t;
  return 3 * u * t * t + t * t * t;
}

/**
 * CSS-style cubic-bezier easing. Control points sit at (c1, 0) and (c2, 1)
 * in normalized segment space, so the curve stays value-monotonic while the
 * handles shape the timing. Solves x(t)=p with Newton-Raphson, returns y(t).
 */
export function cubicBezierEased(p: number, c1: number, c2: number): number {
  const x = Math.max(0, Math.min(1, p));
  const a = Math.max(0, Math.min(1, c1));
  const b = Math.max(0, Math.min(1, c2));
  let t = x;
  for (let i = 0; i < 10; i++) {
    const err = bezierX(t, a, b) - x;
    if (Math.abs(err) < 1e-7) break;
    const d = bezierDX(t, a, b);
    if (Math.abs(d) < 1e-7) break;
    t = Math.max(0, Math.min(1, t - err / d));
  }
  // Bisection fallback if Newton diverged.
  if (Math.abs(bezierX(t, a, b) - x) > 1e-4) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (bezierX(mid, a, b) < x) lo = mid;
      else hi = mid;
    }
    t = (lo + hi) / 2;
  }
  return Math.max(0, Math.min(1, bezierY(t)));
}

/** Apply an easing mode to normalized progress p in [0,1]. */
export function easeProgress(
  mode: EaseMode,
  p: number,
  c1 = 0.42,
  c2 = 0.58,
): number {
  const x = Math.max(0, Math.min(1, p));
  switch (mode) {
    case "linear":
      return x;
    case "hold":
      return 0;
    case "ease-in":
      return x * x * x;
    case "ease-out": {
      const u = 1 - x;
      return 1 - u * u * u;
    }
    case "ease-in-out":
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case "bezier":
      return cubicBezierEased(x, c1, c2);
  }
}
