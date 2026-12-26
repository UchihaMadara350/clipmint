/**
 * ClipMint 5.0 pure-logic tests: text-based editing (word model, range
 * merging, ripple delete), auto-reframe math, stabilizer math.
 * Bundled with esbuild and run under node (no DOM).
 */
import {
  captionsToWords,
  wordsToRanges,
  mergeRanges,
  rangesToRippleDelete,
  rippleShift,
  wordCoveredByRanges,
} from "../components/editor/textedit";
import { deleteRangesFromCaptions } from "../components/editor/captions";
import {
  motionCentroidX,
  centroidToPanX,
  smoothPanCurve,
  mapKfsToClipLocal,
  type ReframeSample,
} from "../components/editor/reframe";
import {
  sadMatch,
  smoothVecPath,
  rollFromDy,
  correctionsToKfs,
} from "../components/editor/stabilize";
import {
  clipDuration,
  type Clip,
  type TextOverlay,
} from "../components/editor/types";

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

let capN = 0;
function makeCaption(over: Partial<TextOverlay> = {}): TextOverlay {
  capN++;
  return {
    id: `ov${capN}`,
    text: "hello world",
    start: 10,
    end: 12,
    position: "bottom",
    size: 48,
    color: "#ffffff",
    ...over,
  };
}

/* ---------------- captionsToWords ---------------- */
{
  const caps = [makeCaption({ id: "c1", text: "hello world", start: 10, end: 12 })];
  const ws = captionsToWords(caps);
  check("words count", ws.length === 2, `${ws.length}`);
  check("word timing even split",
    approx(ws[0].start, 10) && approx(ws[0].end, 11) &&
    approx(ws[1].start, 11) && approx(ws[1].end, 12),
    JSON.stringify(ws.map((w) => [w.start, w.end])));
  check("word ids", ws[0].id === "c1-w0" && ws[1].id === "c1-w1");
  check("word caption link", ws[0].captionId === "c1" && ws[0].index === 0 && ws[1].index === 1);

  const three = captionsToWords([makeCaption({ id: "c2", text: "one two three", start: 0, end: 9 })]);
  check("three words split thirds",
    approx(three[1].start, 3) && approx(three[2].start, 6) && approx(three[2].end, 9));

  const empty = captionsToWords([makeCaption({ id: "c3", text: "   ", start: 0, end: 2 })]);
  check("blank caption yields no words", empty.length === 0);

  const multi = captionsToWords([
    makeCaption({ id: "a", text: "x y", start: 5, end: 7 }),
    makeCaption({ id: "b", text: "z", start: 0, end: 2 }),
  ]);
  check("words sorted by caption start", multi[0].captionId === "b" && multi[2].captionId === "a");
}

/* ---------------- wordsToRanges / mergeRanges ---------------- */
{
  const ws = captionsToWords([makeCaption({ id: "c1", text: "a b c", start: 0, end: 6 })]);
  // words: a[0,2) b[2,4) c[4,6)
  const r1 = wordsToRanges(new Set([ws[0].id, ws[1].id]), ws);
  check("adjacent words merge", r1.length === 1 && approx(r1[0][0], 0) && approx(r1[0][1], 4),
    JSON.stringify(r1));
  const r2 = wordsToRanges([ws[0].id, ws[2].id], ws);
  check("non-adjacent words stay separate", r2.length === 2, JSON.stringify(r2));
  const r3 = wordsToRanges(new Set([ws[0].id, "nope"]), ws);
  check("unknown ids ignored", r3.length === 1 && approx(r3[1]?.[0] ?? r3[0][0], 0));
  check("empty selection", wordsToRanges([], ws).length === 0);

  const m = mergeRanges([[5, 3], [0, 2], [1.5, 4], [10, 12]]);
  check("mergeRanges normalizes + merges",
    m.length === 2 && approx(m[0][0], 0) && approx(m[0][1], 5) && approx(m[1][0], 10),
    JSON.stringify(m));
  const adj = mergeRanges([[0, 2], [2.0005, 4]]);
  check("mergeRanges merges adjacent", adj.length === 1 && approx(adj[0][1], 4));
}

/* ---------------- rangesToRippleDelete ---------------- */
{
  // Basic gap closing across two clips.
  const a = makeClip({ id: "a", start: 0, in: 0, out: 10 });
  const b = makeClip({ id: "b", start: 10, in: 10, out: 20 });
  const out = rangesToRippleDelete([a, b], [[4, 6]]);
  check("ripple count", out.length === 3, `${out.length}`);
  const la = out.find((c) => c.id === "a")!;
  check("left piece kept", approx(la.start, 0) && approx(clipDuration(la), 4), `${la.start} ${clipDuration(la)}`);
  check("left piece out", approx(la.out, 4), `${la.out}`);
  const ra = out.find((c) => c.id !== "a" && c.id !== "b")!;
  check("right piece starts at range start", approx(ra.start, 4), `${ra.start}`);
  check("right piece source continues after range", approx(ra.in, 6) && approx(ra.out, 10), `${ra.in} ${ra.out}`);
  const nb = out.find((c) => c.id === "b")!;
  check("later clip rippled left", approx(nb.start, 8) && approx(clipDuration(nb), 10), `${nb.start}`);
  check("total shortened by range", approx(nb.start + clipDuration(nb), 18));

  // Full clip removal.
  const gone = rangesToRippleDelete([makeClip({ id: "g", start: 4, in: 0, out: 4 })], [[3, 8]]);
  check("fully covered clip removed", gone.length === 0, `${gone.length}`);

  // Head trim: range covers clip head.
  const head = rangesToRippleDelete([makeClip({ id: "h", start: 2, in: 0, out: 10 })], [[0, 3]]);
  check("head trim count", head.length === 1);
  check("head trim rippled", approx(head[0].start, 0) && approx(head[0].in, 1) && approx(clipDuration(head[0]), 9),
    `${head[0].start} ${head[0].in} ${clipDuration(head[0])}`);

  // Tail trim: range overlaps the tail; the part after the range survives, rippled.
  const tail = rangesToRippleDelete([makeClip({ id: "t", start: 5, in: 0, out: 10 })], [[8, 12]]);
  check("tail trim splits", tail.length === 2, `${tail.length}`);
  const tt = tail.find((c) => c.id === "t")!;
  const tt2 = tail.find((c) => c.id !== "t")!;
  check("tail trim head piece", approx(tt.start, 5) && approx(tt.out, 3) && approx(clipDuration(tt), 3),
    `${tt.start} ${tt.out}`);
  check("tail trim tail piece rippled",
    approx(tt2.start, 8) && approx(tt2.in, 7) && approx(tt2.out, 10),
    `${tt2.start} ${tt2.in} ${tt2.out}`);

  // Speed clip: source mapping honors speed.
  const fast = makeClip({ id: "f", start: 0, in: 0, out: 20, speed: 2 });
  check("speed clip duration", approx(clipDuration(fast), 10));
  const fout = rangesToRippleDelete([fast], [[2, 4]]);
  check("speed clip split count", fout.length === 2);
  const fl = fout.find((c) => c.id === "f")!;
  const fr = fout.find((c) => c.id !== "f")!;
  check("speed left out", approx(fl.out, 4), `${fl.out}`);
  check("speed right in/out/start", approx(fr.in, 8) && approx(fr.out, 20) && approx(fr.start, 2),
    `${fr.in} ${fr.out} ${fr.start}`);

  // Keyframe integrity across a middle delete.
  const kf = makeClip({
    id: "k",
    start: 0,
    in: 0,
    out: 10,
    kfs: { x: [{ t: 0, v: 10 }, { t: 5, v: 50 }, { t: 10, v: 90 }] },
    volKfs: [{ t: 2, v: 80 }],
  });
  const kout = rangesToRippleDelete([kf], [[4, 6]]);
  const kl = kout.find((c) => c.id === "k")!;
  const kr = kout.find((c) => c.id !== "k")!;
  // Cut points are sampled into the fragments so the curve has no jump:
  // left keeps {0,10} + sampled {4,42}; right gets sampled {0,58} + {4,90}.
  check("left kfs continuity",
    kl.kfs.x!.length === 2 && approx(kl.kfs.x![0].t, 0) && approx(kl.kfs.x![0].v, 10) &&
    approx(kl.kfs.x![1].t, 4) && approx(kl.kfs.x![1].v, 42, 0.01),
    JSON.stringify(kl.kfs.x));
  check("left volKf sampled at cuts",
    kl.volKfs.length === 3 && approx(kl.volKfs[0].v, 80) && approx(kl.volKfs[2].t, 4),
    JSON.stringify(kl.volKfs));
  check("right kfs rebased with sampled start",
    kr.kfs.x!.length === 2 && approx(kr.kfs.x![0].t, 0) && approx(kr.kfs.x![0].v, 58, 0.01) &&
    approx(kr.kfs.x![1].t, 4) && approx(kr.kfs.x![1].v, 90),
    JSON.stringify(kr.kfs.x));
  check("right volKf sampled across cut",
    kr.volKfs.length === 2 && approx(kr.volKfs[0].t, 0) && approx(kr.volKfs[0].v, 80),
    JSON.stringify(kr.volKfs));

  // Untouched clip: keyframes preserved by reference, start shifted.
  const kx = [{ t: 1, v: 20 }];
  const later = makeClip({ id: "later", start: 20, in: 0, out: 30, kfs: { x: kx } });
  const lout = rangesToRippleDelete([later], [[0, 5]]);
  check("untouched shift", lout.length === 1 && approx(lout[0].start, 15));
  check("untouched kfs identity", lout[0].kfs.x === kx);

  // Multiple ranges + multi-track.
  const m1 = makeClip({ id: "m1", track: "V1", start: 0, out: 30 });
  const m2 = makeClip({ id: "m2", track: "A1", start: 0, out: 30 });
  const mout = rangesToRippleDelete([m1, m2], [[2, 4], [10, 14]]);
  check("multi-range both tracks", mout.length === 6, `${mout.length}`);
  const m1b = mout.find((c) => c.id === "m1")!;
  const m1mid = mout.filter((c) => c.track === "V1" && c.id !== "m1")[0];
  check("multi-range first piece", approx(m1b.start, 0) && approx(clipDuration(m1b), 2));
  check("multi-range middle piece rippled",
    approx(m1mid.start, 2) && approx(clipDuration(m1mid), 6), `${m1mid.start} ${clipDuration(m1mid)}`);

  // Empty ranges = identity.
  const ident = [makeClip({ id: "i" })];
  check("empty ranges identity", rangesToRippleDelete(ident, []) === ident);

  // rippleShift helper.
  check("rippleShift", approx(rippleShift(1, [[0, 2], [5, 7]]), 0) && approx(rippleShift(5, [[0, 2], [5, 7]]), 2) &&
    approx(rippleShift(100, [[0, 2], [5, 7]]), 4));

  // wordCoveredByRanges 50% rule.
  const w = { id: "w", word: "hi", start: 10, end: 12, captionId: "c", index: 0 };
  check("word covered", wordCoveredByRanges(w, [[10, 12]]));
  check("word half-covered", wordCoveredByRanges(w, [[10, 11]]));
  check("word not covered", !wordCoveredByRanges(w, [[11.5, 14]]));
}

/* ---------------- deleteRangesFromCaptions ---------------- */
{
  const caps = [
    makeCaption({ id: "c1", text: "hello world", start: 10, end: 12 }),
    makeCaption({ id: "c2", text: "foo bar", start: 14, end: 16 }),
  ];
  // Delete exactly the "hello" word range [10,11).
  const out = deleteRangesFromCaptions(caps, [[10, 11]]);
  check("caption word removed", out.length === 2, `${out.length}`);
  const first = out[0];
  check("surviving word re-timed",
    first.text === "world" && approx(first.start, 10) && approx(first.end, 11),
    `${first.text} ${first.start} ${first.end}`);
  const second = out[1];
  check("later caption rippled", second.text === "foo bar" && approx(second.start, 13) && approx(second.end, 15),
    `${second.text} ${second.start} ${second.end}`);

  // Middle-word delete splits a caption into two runs.
  const mid = deleteRangesFromCaptions(
    [makeCaption({ id: "m", text: "a b c d", start: 0, end: 4 })],
    [[1, 2]],
  );
  check("middle delete splits caption", mid.length === 2, `${mid.length}`);
  check("split runs",
    mid[0].text === "a" && approx(mid[0].start, 0) &&
    mid[1].text === "c d" && approx(mid[1].start, 1) && approx(mid[1].end, 3),
    JSON.stringify(mid.map((c) => [c.text, c.start, c.end])));

  // Whole caption deleted.
  const all = deleteRangesFromCaptions([makeCaption({ id: "z", text: "gone", start: 0, end: 2 })], [[0, 5]]);
  check("fully deleted caption dropped", all.length === 0);
}

/* ---------------- reframe math ---------------- */
{
  // centroidToPanX: 16:9 source into 9:16 target.
  const ratio = 16 / 9 / (9 / 16);
  check("panX centered", approx(centroidToPanX(0.5, 16 / 9, 9 / 16), 50));
  const edge = centroidToPanX(0, 16 / 9, 9 / 16);
  const half = 0.5 / ratio;
  check("panX clamps crop inside frame",
    approx(edge, 50 + 100 * ratio * (0.5 - half), 1e-9), `${edge}`);
  check("panX symmetric", approx(edge + centroidToPanX(1, 16 / 9, 9 / 16), 100, 1e-9),
    `${centroidToPanX(1, 16 / 9, 9 / 16)}`);
  check("panX flat when source narrower", centroidToPanX(0.2, 9 / 16, 9 / 16) === 50);

  // smoothPanCurve: jitter is damped, t preserved.
  const noisy: ReframeSample[] = [0, 1, 2, 3, 4, 5, 6].map((t) => ({
    t: t * 0.5,
    motionX: 0.5,
    panX: t % 2 === 0 ? 40 : 60,
  }));
  const sm = smoothPanCurve(noisy, 1.5);
  check("smoothPanCurve length", sm.length === noisy.length);
  check("smoothPanCurve t preserved", sm.every((k, i) => approx(k.t, noisy[i].t)));
  const maxDev = Math.max(...sm.map((k) => Math.abs(k.v - 50)));
  check("smoothPanCurve damps jitter", maxDev < 10, `${maxDev}`);
  const mid = sm[3].v;
  check("smoothPanCurve pulls toward mean", Math.abs(mid - 50) < 10, `${mid}`);
  check("smoothPanCurve empty", smoothPanCurve([]).length === 0);

  // motionCentroidX on synthetic frames.
  const W = 10, H = 10;
  const prev = new Uint8Array(W * H).fill(20);
  const cur = new Uint8Array(W * H).fill(20);
  for (let y = 2; y < 5; y++)
    for (let x = 6; x < 9; x++) cur[y * W + x] = 200;
  const cx = motionCentroidX(prev, cur, W, H);
  check("motionCentroidX finds motion", cx !== null && approx(cx!, 0.7, 0.05), `${cx}`);
  const same = motionCentroidX(prev, prev, W, H);
  check("motionCentroidX static -> null", same === null);

  // mapKfsToClipLocal.
  const clip = makeClip({ start: 10, in: 5, out: 15, speed: 1 });
  const mapped = mapKfsToClipLocal(
    [{ t: 5, v: 1 }, { t: 10, v: 2 }, { t: 20, v: 3 }],
    clip,
  );
  check("mapKfsToClipLocal drops out-of-range",
    mapped.length === 2 && approx(mapped[0].t, 0) && approx(mapped[1].t, 5) &&
    approx(mapped[0].v, 1) && approx(mapped[1].v, 2),
    JSON.stringify(mapped));
  const fast = makeClip({ start: 0, in: 0, out: 20, speed: 2 });
  const mappedFast = mapKfsToClipLocal([{ t: 10, v: 9 }], fast);
  check("mapKfsToClipLocal honors speed", mappedFast.length === 1 && approx(mappedFast[0].t, 5), `${mappedFast[0]?.t}`);
}

/* ---------------- stabilizer math ---------------- */
{
  // SAD block match on synthetic shifted frames.
  const W = 64, H = 64;
  const mkFrame = (sx: number, sy: number): Uint8Array => {
    const f = new Uint8Array(W * H).fill(10);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) f[(sy + y) * W + (sx + x)] = 200;
    return f;
  };
  const prev = mkFrame(30, 30);
  const cur = mkFrame(35, 27); // content moved +5, -3
  const m = sadMatch(prev, W, H, cur, W, H, 26, 26, 16, 16, 8);
  check("sadMatch finds displacement", m.dx === 5 && m.dy === -3, `${m.dx},${m.dy}`);
  check("sadMatch perfect score", m.sad === 0, `${m.sad}`);
  const still = sadMatch(prev, W, H, prev, W, H, 26, 26, 16, 16, 8);
  check("sadMatch static -> zero", still.dx === 0 && still.dy === 0 && still.sad === 0);

  // Path smoothing damps jitter, preserves constants.
  const jitter = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }];
  const sm = smoothVecPath(jitter, 3);
  check("smoothVecPath length", sm.length === jitter.length);
  check("smoothVecPath damps", Math.abs(sm[2].x) < 10 && approx(sm[2].x, 20 / 3, 1e-9), `${sm[2].x}`);
  const flat = smoothVecPath([{ x: 4, y: -2 }, { x: 4, y: -2 }], 5);
  check("smoothVecPath preserves constant", approx(flat[0].x, 4) && approx(flat[1].y, -2));
  check("smoothVecPath empty", smoothVecPath([], 3).length === 0);

  // Roll from differential dy.
  const roll = rollFromDy(2, -2, 0, 40);
  check("rollFromDy", approx(roll, Math.atan2(-4, 40)), `${roll}`);
  check("rollFromDy zero span", rollFromDy(2, -2, 5, 5) === 0);

  // Corrections -> keyframes.
  const { dx, dy } = correctionsToKfs([0, 1], [{ x: 48, y: 0 }, { x: -24, y: 12 }], 50, 50, 96, 54);
  check("correctionsToKfs dx", approx(dx[0].v, 100) && approx(dx[1].v, 25), `${dx[0].v} ${dx[1].v}`);
  check("correctionsToKfs dy", approx(dy[0].v, 50) && approx(dy[1].v, 50 + (12 / 54) * 100, 1e-9), `${dy[1].v}`);
  check("correctionsToKfs t", dx[0].t === 0 && dx[1].t === 1);
}

console.log(`\neditor5-features: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
