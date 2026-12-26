/**
 * ClipMint 3.0 pure-logic tests — easing, time remapping, SRT, Looks.
 * Run: npm test (esbuild bundle -> node).
 */
import { easeProgress } from "../components/editor/anim";
import {
  clipDuration,
  evalKfs,
  sourceTimeAt,
  speedAt,
  totalDuration,
  type Clip,
  type Keyframe,
} from "../components/editor/types";
import { captionsToSRT, formatSrtTime } from "../components/editor/captions";
import { LOOKS, makeLookEffects } from "../components/editor/looks";

let passed = 0;
let failed = 0;

function ok(name: string, cond: boolean, extra = ""): void {
  if (cond) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    console.log(`  FAIL - ${name}${extra ? ` (${extra})` : ""}`);
  }
}

function approx(a: number, b: number, tol = 1e-6): boolean {
  return Math.abs(a - b) <= tol;
}

function makeClip(over: Partial<Clip> = {}): Clip {
  return {
    id: "c1",
    kind: "video",
    assetId: null,
    name: "C",
    track: "V1",
    start: 0,
    in: 2,
    out: 12,
    volume: 100,
    volKfs: [],
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    speedKfs: [],
    posX: 50,
    posY: 50,
    scale: 100,
    rotation: 0,
    opacity: 100,
    kfs: { x: [], y: [], scale: [], rotation: [], opacity: [] },
    cropL: 0,
    cropR: 0,
    cropT: 0,
    cropB: 0,
    masks: [],
    audioFx: [],
    duckRole: "none",
    effects: [],
    ...over,
  };
}

console.log("easing");
{
  ok("linear midpoint", approx(easeProgress("linear", 0.5), 0.5));
  ok("linear endpoints", approx(easeProgress("linear", 0), 0) && approx(easeProgress("linear", 1), 1));
  ok("hold returns 0 (value held at left key)", approx(easeProgress("hold", 0.9), 0) && approx(easeProgress("hold", 0), 0));
  ok("ease-in slower at start", easeProgress("ease-in", 0.25) < 0.25);
  ok("ease-out faster at start", easeProgress("ease-out", 0.25) > 0.25);
  ok(
    "ease-in-out symmetric",
    approx(easeProgress("ease-in-out", 0.3), 1 - easeProgress("ease-in-out", 0.7), 1e-4),
  );
  ok("ease-in-out midpoint is 0.5", approx(easeProgress("ease-in-out", 0.5), 0.5, 1e-4));
  // c1/c2 are CSS cubic-bezier x-positions: control points at (c1,0),(c2,1).
  // With c1=c2=0.5 the curve is symmetric: easing(0.5)=0.5.
  const sym = easeProgress("bezier", 0.5, 0.5, 0.5);
  ok("symmetric bezier midpoint", approx(sym, 0.5, 1e-4), String(sym));
  // Standard CSS ease is monotonic.
  let mono = true;
  let prev = -1;
  for (let i = 0; i <= 20; i++) {
    const v = easeProgress("bezier", i / 20, 0.42, 0.58);
    if (v < prev - 1e-9) mono = false;
    prev = v;
  }
  ok("css-ease bezier monotonic", mono);
  ok("bezier eases in", easeProgress("bezier", 0.2, 0.42, 0.58) < 0.2);
  // Clamped out-of-range.
  ok("clamps below 0", approx(easeProgress("ease-out", -2), 0));
  ok("clamps above 1", approx(easeProgress("ease-in", 3), 1));
}

console.log("keyframe evaluation");
{
  const lin: Keyframe[] = [
    { t: 0, v: 0 },
    { t: 10, v: 100 },
  ];
  ok("linear eval midpoint", approx(evalKfs(lin, 0, 5), 50));
  ok("linear before first", approx(evalKfs(lin, 0, -3), 0));
  ok("linear after last", approx(evalKfs(lin, 0, 99), 100));
  ok("empty kfs returns base", approx(evalKfs([], 42, 5), 42));
  const held: Keyframe[] = [
    { t: 0, v: 10, ease: "hold" },
    { t: 5, v: 90 },
  ];
  ok("hold keeps left value", approx(evalKfs(held, 0, 4.9), 10));
  ok("hold jumps at key", approx(evalKfs(held, 0, 5), 90));
  const eased: Keyframe[] = [
    { t: 0, v: 0, ease: "ease-in-out" },
    { t: 10, v: 100 },
  ];
  ok("eased midpoint ~50", approx(evalKfs(eased, 0, 5), 50, 1e-3));
  ok("eased slower at start", evalKfs(eased, 0, 2) < 20);
  const bz: Keyframe[] = [
    { t: 0, v: 0, ease: "bezier", c1: 0.9, c2: 0.1 },
    { t: 4, v: 40 },
  ];
  const bv = evalKfs(bz, 0, 2);
  ok("bezier keyframe interpolates", bv >= 0 && bv <= 40 && Number.isFinite(bv), String(bv));
}

console.log("time remapping");
{
  // No ramps: classic in + t*speed.
  const flat = makeClip({ in: 2, out: 12, speed: 2 });
  ok("flat sourceTimeAt", approx(sourceTimeAt(flat, 3), 2 + 6));
  ok("flat speedAt", approx(speedAt(flat, 1), 2));
  ok("flat duration", approx(clipDuration(flat), (12 - 2) / 2));
  // Constant 2x ramp as curve.
  const ramped = makeClip({
    in: 0,
    out: 8,
    speed: 1,
    speedKfs: [
      { t: 0, v: 2 },
      { t: 4, v: 2 },
    ],
  });
  ok("2x curve maps t=2 to source 4", approx(sourceTimeAt(ramped, 2), 4, 0.05), String(sourceTimeAt(ramped, 2)));
  ok("2x curve duration halves", approx(clipDuration(ramped), 4, 0.05), String(clipDuration(ramped)));
  // Linear ramp 1x -> 3x over 4s: integral = 4*(1+3)/2 = 8.
  const ramp = makeClip({
    in: 0,
    out: 8,
    speed: 1,
    speedKfs: [
      { t: 0, v: 1 },
      { t: 4, v: 3 },
    ],
  });
  ok("ramp integral", approx(sourceTimeAt(ramp, 4), 8, 0.1), String(sourceTimeAt(ramp, 4)));
  // speed(t)=1+0.5t on [0,4]: integral to T is T+T^2/4 = 8 -> T=4.
  ok("ramp duration 4s", approx(clipDuration(ramp), 4, 0.1), String(clipDuration(ramp)));
  // Duration grows when slowing down.
  const slow = makeClip({
    in: 0,
    out: 8,
    speed: 1,
    speedKfs: [
      { t: 0, v: 0.5 },
      { t: 16, v: 0.5 },
    ],
  });
  ok("slow-mo doubles duration", approx(clipDuration(slow), 16, 0.1), String(clipDuration(slow)));
  // speedAt clamps.
  const wild = makeClip({ speedKfs: [{ t: 0, v: 100 }] });
  ok("speedAt clamps to 8", approx(speedAt(wild, 0), 8));
  const zero = makeClip({ speedKfs: [{ t: 0, v: 0 }] });
  ok("speedAt clamps to 0.05 floor", approx(speedAt(zero, 0), 0.05));
  // Multi-clip total.
  const a = makeClip({ start: 0, in: 0, out: 4, speed: 1 });
  const b = makeClip({ start: 4, in: 0, out: 8, speed: 2 });
  ok("totalDuration mixes ramps", approx(totalDuration([a, b]), 4 + 4));
}

console.log("SRT");
{
  ok("format 61.5s", formatSrtTime(61.5) === "00:01:01,500", formatSrtTime(61.5));
  ok("format zero", formatSrtTime(0) === "00:00:00,000");
  ok("format rounds ms", formatSrtTime(1.9999) === "00:00:01,999" || formatSrtTime(1.9999) === "00:00:02,000", formatSrtTime(1.9999));
  const srt = captionsToSRT([
    { id: "o1", text: "Hello world", start: 1, end: 3, position: "bottom", size: 48, color: "#fff" },
    { id: "o2", text: "Second line", start: 4.5, end: 6, position: "top", size: 48, color: "#fff" },
  ]);
  ok("srt has two numbered blocks", srt.includes("1\n00:00:01,000 --> 00:00:03,000\nHello world") && srt.includes("2\n00:00:04,500 --> 00:00:06,000\nSecond line"), JSON.stringify(srt));
  ok("srt blocks separated", srt.trim().split("\n\n").length === 2);
  ok("empty captions -> empty srt", captionsToSRT([]) === "");
}

console.log("looks");
{
  ok("8 looks defined", LOOKS.length === 8, String(LOOKS.length));
  ok("look ids unique", new Set(LOOKS.map((l) => l.id)).size === LOOKS.length);
  for (const look of LOOKS) {
    const fx = makeLookEffects(look);
    const ids = new Set(fx.map((f) => f.id));
    const paramsOk = fx.every((f) => Object.values(f.params).every((v) => typeof v === "number"));
    ok(`look "${look.id}" -> ${fx.length} valid effects, unique ids`, ids.size === fx.length && paramsOk);
  }
  const clean = LOOKS.find((l) => l.id === "clean")!;
  ok("clean look removes all", makeLookEffects(clean).length === 0);
  const noir = LOOKS.find((l) => l.id === "noir")!;
  ok("noir has grayscale", makeLookEffects(noir).some((f) => f.type === "grayscale"));
}

console.log(`\neditor3: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
