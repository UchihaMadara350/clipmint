/**
 * ClipMint 4.0 pure-logic tests: vector masks, color grading math,
 * audio ducking/gate curves, nested-sequence resolution.
 * Bundled with esbuild and run under node (no DOM).
 */
import {
  makeMask,
  evalMask,
  makeSequence,
  flattenTimeline,
  sequenceDuration,
  type Clip,
  type Sequence,
} from "../components/editor/types";
import {
  hslToRgb,
  applyColorWheelsPx,
  buildCurveLut,
  applyCurvesPx,
} from "../components/editor/color";
import {
  duckTargetAt,
  smoothDuckCurve,
  gateCurveFromSamples,
  gateEnvelopeFromEnergy,
  buildDuckGainCurve,
  dbToGain,
} from "../components/editor/audio";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra = ""): void {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.log(`  FAIL - ${name}${extra ? ` (${extra})` : ""}`);
  }
}
function approx(a: number, b: number, tol = 1e-6): boolean {
  return Math.abs(a - b) <= tol;
}

let clipN = 0;
function makeClip(over: Partial<Clip> = {}): Clip {
  clipN++;
  return {
    id: `c${clipN}`,
    kind: "video",
    assetId: null,
    name: "C",
    track: "V1",
    start: 0,
    in: 0,
    out: 10,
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
    kfs: {},
    cropL: 0,
    cropR: 0,
    cropT: 0,
    cropB: 0,
    effects: [],
    masks: [],
    audioFx: [],
    duckRole: "none",
    ...over,
  };
}

/* ---------------- masks ---------------- */
{
  const m = makeMask("ellipse");
  check("makeMask defaults", m.shape === "ellipse" && m.posX === 50 && m.opacity === 100);
  const r = evalMask(m, 3);
  check("evalMask static", r.posX === 50 && r.size === 30 && r.rotation === 0);

  const mk = makeMask("rect");
  mk.kfs.x = [
    { t: 0, v: 10, ease: "linear" },
    { t: 10, v: 90, ease: "linear" },
  ];
  const r0 = evalMask(mk, 0);
  const r5 = evalMask(mk, 5);
  const r10 = evalMask(mk, 10);
  check("evalMask keyframed x", approx(r0.posX, 10) && approx(r5.posX, 50, 0.5) && approx(r10.posX, 90));

  const inv = makeMask("rect");
  inv.invert = true;
  inv.opacity = 40;
  const ri = evalMask(inv, 0);
  check("evalMask invert/opacity", ri.invert === true && ri.opacity === 40);

  const tiny = makeMask("rect");
  tiny.size = 0;
  check("evalMask clamps size", evalMask(tiny, 0).size > 0);
}

/* ---------------- color wheels ---------------- */
{
  const [r, g, b] = hslToRgb(0, 100, 50);
  check("hslToRgb red", Math.round(r) === 255 && Math.round(g) === 0 && Math.round(b) === 0);
  const [gr, gg, gb] = hslToRgb(0, 0, 50);
  check("hslToRgb gray", approx(gr, 127.5, 1) && approx(gg, 127.5, 1) && approx(gb, 127.5, 1));

  const zero = {
    shHue: 200, shSat: 0, shLuma: 0,
    midHue: 200, midSat: 0, midLuma: 0,
    hiHue: 200, hiSat: 0, hiLuma: 0,
  };
  const [ir, ig, ib] = applyColorWheelsPx(100, 150, 200, zero);
  check("wheels identity", approx(ir, 100, 0.5) && approx(ig, 150, 0.5) && approx(ib, 200, 0.5));

  // Shadow lift raises dark pixels, leaves bright ones alone.
  const lift = { ...zero, shLuma: 100 };
  const [dr] = applyColorWheelsPx(30, 30, 30, lift);
  const [br] = applyColorWheelsPx(250, 250, 250, lift);
  check("wheels shadow lift targets darks", dr > 60 && br < 258, `dr=${dr} br=${br}`);

  // Highlight gain raises bright pixels only.
  const gain = { ...zero, hiLuma: 100 };
  const [hr2] = applyColorWheelsPx(250, 250, 250, gain);
  const [lr2] = applyColorWheelsPx(20, 20, 20, gain);
  check("wheels highlight gain targets brights", hr2 === 255 && lr2 < 40, `hr=${hr2} lr=${lr2}`);

  // Shadow tint pushes dark pixels toward the hue.
  const tint = { ...zero, shHue: 0, shSat: 100 };
  const [tr, tg, tb] = applyColorWheelsPx(20, 20, 20, tint);
  check("wheels shadow tint reddens darks", tr > tg && tr > tb, `${tr},${tg},${tb}`);
}

/* ---------------- rgb curves ---------------- */
{
  const ident = buildCurveLut([
    [0, 0],
    [1, 1],
  ]);
  check("curve identity", ident[0] === 0 && ident[128] === 128 && ident[255] === 255);

  const inv = buildCurveLut([
    [0, 1],
    [1, 0],
  ]);
  check("curve invert", inv[0] === 255 && inv[255] === 0 && inv[128] === 127);

  const liftMid = buildCurveLut([
    [0, 0],
    [0.5, 0.75],
    [1, 1],
  ]);
  check("curve mid lift", liftMid[128] > 160 && liftMid[128] < 210, `${liftMid[128]}`);

  const [r, g, b] = applyCurvesPx(10, 20, 30, ident, ident, ident, ident);
  check("applyCurves identity", r === 10 && g === 20 && b === 30);

  const [r2] = applyCurvesPx(10, 20, 30, inv, ident, ident, ident);
  check("applyCurves master invert", r2 === 245, `${r2}`);
}

/* ---------------- ducking ---------------- */
{
  const ranges = [
    { start: 2, end: 4 },
    { start: 10, end: 12 },
  ];
  check("duckTarget inactive", duckTargetAt(0, ranges, 8) === 1);
  check("duckTarget active", approx(duckTargetAt(3, ranges, 8), dbToGain(-8)));
  check("duckTarget boundary start", approx(duckTargetAt(2, ranges, 6), dbToGain(-6)));
  check("duckTarget boundary end", duckTargetAt(4, ranges, 6) === 1);
  check("duckTarget zero amount", duckTargetAt(3, ranges, 0) === 1);

  const sr = 100;
  const targets = new Float32Array(sr * 2);
  for (let i = 0; i < targets.length; i++) targets[i] = i < sr ? 1 : 0.25;
  const env = smoothDuckCurve(targets, sr, 0.05, 0.5);
  check("smoothDuck starts near 1", env[0] > 0.99);
  check("smoothDuck converges down", env[env.length - 1] < 0.3, `${env[env.length - 1]}`);
  // attack (closing) is faster than release (opening)
  const up = new Float32Array([0.25, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  const envUp = smoothDuckCurve(up, 10, 0.05, 5);
  check("smoothDuck release slower than attack", envUp[1] < 0.9, `${envUp[1]}`);

  const curve = buildDuckGainCurve(ranges, 8, 0.05, 0.5, 14, 50);
  check("buildDuckGainCurve length", curve.length === 700);
  check("buildDuckGainCurve dips in dialogue", curve[Math.floor(3 * 50)] < 0.7);
  check("buildDuckGainCurve unity outside", curve[0] > 0.99 && curve[Math.floor(6 * 50)] > 0.9);
  const curveOff = buildDuckGainCurve(ranges, 8, 0.05, 0.5, 4, 50, 2);
  check("buildDuckGainCurve t0 offset", curveOff[0] < 0.99, `${curveOff[0]}`);
}

/* ---------------- noise gate ---------------- */
{
  const sr = 1000;
  const silence = new Float32Array(sr);
  const g0 = gateCurveFromSamples(silence, sr, -45, 0.005, 0.2);
  check("gate silence stays closed", g0[g0.length - 1] < 0.01);

  const loud = new Float32Array(sr);
  for (let i = 0; i < sr; i++) loud[i] = Math.sin((i / sr) * Math.PI * 40) * 0.8;
  const g1 = gateCurveFromSamples(loud, sr, -45, 0.005, 0.2);
  check("gate loud opens", g1[g1.length - 1] > 0.9, `${g1[g1.length - 1]}`);

  // Speech-like burst between silences: gate follows.
  const mixed = new Float32Array(sr * 3);
  for (let i = sr; i < sr * 2; i++) mixed[i] = Math.sin((i / sr) * Math.PI * 40) * 0.8;
  const g2 = gateCurveFromSamples(mixed, sr, -45, 0.005, 0.05);
  check("gate opens on burst", g2[Math.floor(sr * 1.5)] > 0.8);
  check("gate closes after burst", g2[g2.length - 1] < 0.2, `${g2[g2.length - 1]}`);

  check("gate empty input", gateCurveFromSamples(new Float32Array(0), sr, -45, 0.005, 0.2).length === 0);
}

/* ---------------- bus gate envelope (offline) ---------------- */
{
  // Energy envelope: silent, then loud (energy 0.25 >> thr^2), then silent.
  const hz = 10;
  const energy = new Float32Array(hz * 3);
  for (let i = hz; i < hz * 2; i++) energy[i] = 0.25;
  const g = gateEnvelopeFromEnergy(energy, -20, 0.05, 0.1, hz);
  check("bus gate opens on energy", g[hz + 2] > 0.8, `${g[hz + 2]}`);
  check("bus gate closes after energy", g[g.length - 1] < 0.2, `${g[g.length - 1]}`);
  check("bus gate starts closed", g[0] < 0.5, `${g[0]}`);

  const silent = new Float32Array(hz * 2);
  const g0 = gateEnvelopeFromEnergy(silent, -45, 0.005, 0.2, hz);
  check("bus gate silent stays closed", g0[g0.length - 1] < 0.01);

  const hot = new Float32Array(hz);
  for (let i = 0; i < hz; i++) hot[i] = 1;
  const g1 = gateEnvelopeFromEnergy(hot, -45, 0.001, 0.2, hz);
  check("bus gate hot opens fast", g1[2] > 0.9, `${g1[2]}`);

  check("bus gate empty input", gateEnvelopeFromEnergy(new Float32Array(0), -45, 0.005, 0.2, hz).length === 0);
}

/* ---------------- nested sequences ---------------- */
{
  const sub1 = makeClip({ id: "s1", start: 0, out: 5, volume: 50 });
  const sub2 = makeClip({ id: "s2", start: 5, out: 10, duckRole: "dialogue" });
  const seqA = makeSequence("A");
  seqA.clips = [sub1, sub2];

  const nest = makeClip({ id: "n1", start: 10, out: 20, nestId: seqA.id, volume: 80 });
  const top = makeClip({ id: "t1", start: 0, out: 4 });

  const flat = flattenTimeline([top, nest], [makeSequence("Main"), seqA]);
  check("flatten count", flat.length === 3, `${flat.length}`);
  const f1 = flat.find((f) => f.key === "n1>s1")!;
  check("flatten key path", !!f1);
  check("flatten start offset", f1.clip.start === 10, `${f1.clip.start}`);
  check("flatten volScale", approx(f1.volScale, 0.8), `${f1.volScale}`);
  const f2 = flat.find((f) => f.key === "n1>s2")!;
  check("flatten preserves duckRole", f2.clip.duckRole === "dialogue");
  check("flatten keeps top-level", flat.some((f) => f.key === "t1"));

  // Nested nest (two levels).
  const inner = makeSequence("Inner");
  inner.clips = [makeClip({ id: "deep", start: 2, out: 6, volume: 50 })];
  const mid = makeClip({ id: "mid", start: 3, out: 12, nestId: inner.id, volume: 50 });
  seqA.clips.push(mid);
  const flat2 = flattenTimeline([nest], [makeSequence("Main"), seqA, inner]);
  const deep = flat2.find((f) => f.key === "n1>mid>deep")!;
  check("flatten two levels", !!deep);
  check("flatten two-level start", deep.clip.start === 10 + 3 + 2, `${deep.clip.start}`);
  check("flatten two-level vol", approx(deep.volScale, 0.8 * 0.5), `${deep.volScale}`);

  // Cycle guard: sequence nesting itself is skipped.
  const cyc = makeSequence("Cyc");
  const selfNest = makeClip({ id: "self", start: 0, out: 5, nestId: cyc.id });
  cyc.clips = [selfNest, makeClip({ id: "ok", start: 0, out: 3 })];
  const flatCyc = flattenTimeline([selfNest], [makeSequence("Main"), cyc]);
  check("cycle guard skips self", flatCyc.length === 1 && flatCyc[0].key === "self>ok", JSON.stringify(flatCyc.map((f) => f.key)));

  // Mutual cycle: A -> B -> A.
  const seqX = makeSequence("X");
  const seqY = makeSequence("Y");
  seqX.clips = [makeClip({ id: "nx", start: 0, out: 5, nestId: seqY.id })];
  seqY.clips = [makeClip({ id: "ny", start: 0, out: 5, nestId: seqX.id })];
  const flatXY = flattenTimeline(seqX.clips, [makeSequence("Main"), seqX, seqY]);
  check("mutual cycle terminates", flatXY.length === 0, `${flatXY.length}`);

  // Missing sequence id is skipped.
  const ghost = makeClip({ id: "ghost", start: 0, out: 5, nestId: "nope" });
  check("missing sequence skipped", flattenTimeline([ghost], []).length === 0);

  // sequenceDuration helper.
  const sq = makeSequence("Q");
  sq.clips = [makeClip({ start: 0, out: 4 }), makeClip({ start: 6, out: 10 })];
  check("sequenceDuration", sequenceDuration(sq) === 16, `${sequenceDuration(sq)}`);
}

console.log(`\neditor4: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
