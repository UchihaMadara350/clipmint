/**
 * ClipMint 5.0 UI pure-logic tests — shuttle stepping, bin grouping/filter,
 * insert/overwrite range math, first-free-slot, playhead-follow gating.
 * Bundled with esbuild and run under node (no DOM).
 * (Deliberately NOT wired into tests/all.ts — the coordinator adds the import.)
 */
import {
  clampClipSpeed,
  firstFreeSlotPure,
  groupAssetsByBin,
  matchAssetQuery,
  mayFollowPlayhead,
  nextShuttleSpeed,
  overlappingClipIds,
  shuttleLabel,
  sourceRangeFor,
  targetTrackForAsset,
  binDisplayName,
} from "../components/editor/ui5";
import { type Asset, type Clip } from "../components/editor/types";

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

let assetN = 0;
function makeAsset(over: Partial<Asset> = {}): Asset {
  assetN++;
  return {
    id: `a${assetN}`,
    kind: "video",
    name: `clip${assetN}.mp4`,
    url: "blob:x",
    duration: 20,
    thumb: "",
    filmstrip: [],
    waveform: null,
    ...over,
  };
}

{
  // --- shuttle stepping (0 = stopped) ---
  check("L from stopped -> 1x", nextShuttleSpeed(0, "l") === 1);
  check("L from reverse -> 1x", nextShuttleSpeed(-4, "l") === 1);
  check("L 1->2", nextShuttleSpeed(1, "l") === 2);
  check("L 2->4", nextShuttleSpeed(2, "l") === 4);
  check("L 4->8", nextShuttleSpeed(4, "l") === 8);
  check("L caps at 8", nextShuttleSpeed(8, "l") === 8);
  check("J from stopped -> -1", nextShuttleSpeed(0, "j") === -1);
  check("J from forward -> -1", nextShuttleSpeed(2, "j") === -1);
  check("J -1->-2", nextShuttleSpeed(-1, "j") === -2);
  check("J -2->-4", nextShuttleSpeed(-2, "j") === -4);
  check("J -4->-8", nextShuttleSpeed(-4, "j") === -8);
  check("J caps at -8", nextShuttleSpeed(-8, "j") === -8);
  check("K always -> 0", nextShuttleSpeed(4, "k") === 0 && nextShuttleSpeed(-2, "k") === 0);
  check("label 2x", shuttleLabel(2) === "2x");
  check("label -4x", shuttleLabel(-4) === "-4x");
  check("label paused", shuttleLabel(0) === "paused");
}

{
  // --- bin search / grouping ---
  const a1 = makeAsset({ name: "Beach Trip.mp4", kind: "video" });
  const a2 = makeAsset({ name: "podcast.wav", kind: "audio" });
  const a3 = makeAsset({ name: "Sunset.png", kind: "image" });
  check("query matches name", matchAssetQuery(a1, "beach"));
  check("query case-insensitive", matchAssetQuery(a1, "BEACH"));
  check("query matches kind", matchAssetQuery(a2, "audio"));
  check("query no match", !matchAssetQuery(a3, "beach"));
  check("empty query matches all", matchAssetQuery(a3, "  "));

  const groups = groupAssetsByBin([a1, a2, a3], { [a1.id]: "B-roll", [a2.id]: "B-roll" });
  check("two bins", groups.length === 2, `${groups.length}`);
  check("default bin first", groups[0].bin === "");
  check("main bin has image", groups[0].items.length === 1 && groups[0].items[0].id === a3.id);
  check("b-roll bin has two", groups[1].items.length === 2);
  check("display name default", binDisplayName("") === "Main bin");
  check("display name custom", binDisplayName("B-roll") === "B-roll");
}

{
  // --- insert / overwrite math ---
  check("video -> V1", targetTrackForAsset("video") === "V1");
  check("image -> V1", targetTrackForAsset("image") === "V1");
  check("audio -> A1", targetTrackForAsset("audio") === "A1");

  const v = makeAsset({ kind: "video", duration: 30 });
  const r1 = sourceRangeFor(v, null, null);
  check("full range default", r1.in === 0 && r1.out === 30, JSON.stringify(r1));
  const r2 = sourceRangeFor(v, 5, 12);
  check("marks honored", r2.in === 5 && r2.out === 12);
  const r3 = sourceRangeFor(v, 40, 50);
  check("marks clamped to duration", r3.in === 30 - 0 || r3.in <= 30, JSON.stringify(r3));
  const r4 = sourceRangeFor(v, 10, 10);
  check("zero range falls back", r4.out > r4.in, JSON.stringify(r4));
  const img = makeAsset({ kind: "image", duration: 999 });
  const r5 = sourceRangeFor(img, null, null);
  check("image defaults to 5s still", r5.in === 0 && r5.out === 5, JSON.stringify(r5));

  const clips = [
    makeClip({ id: "x1", track: "V1", start: 0, in: 0, out: 4 }),
    makeClip({ id: "x2", track: "V1", start: 6, in: 0, out: 4 }),
    makeClip({ id: "x3", track: "A1", start: 2, in: 0, out: 4 }),
  ];
  check("free slot at gap start", firstFreeSlotPure(clips, "V1", 0, 2) === 4, `${firstFreeSlotPure(clips, "V1", 0, 2)}`);
  check("free slot inside clip pushes past", firstFreeSlotPure(clips, "V1", 1, 2) === 4);
  check("free slot after all", firstFreeSlotPure(clips, "V1", 11, 3) === 11);
  check("free slot on empty track", firstFreeSlotPure(clips, "V2", 1, 2) === 1);
  check("free slot negative clamps then pushes past clip", firstFreeSlotPure(clips, "V1", -5, 1) === 4);
  check("free slot negative on empty track", firstFreeSlotPure(clips, "V2", -5, 1) === 0);

  const hit = overlappingClipIds(clips, ["V1"], 3, 7);
  check("overlap finds both edges", hit.length === 2 && hit.includes("x1") && hit.includes("x2"), hit.join(","));
  const hitA = overlappingClipIds(clips, ["A1"], 3, 7);
  check("track filter works", hitA.length === 1 && hitA[0] === "x3");
  const hitNone = overlappingClipIds(clips, ["V1"], 4.05, 5.95);
  check("pure gap has no overlap", hitNone.length === 0, hitNone.join(","));
  const hitExcl = overlappingClipIds(clips, ["V1"], 3, 7, "x1");
  check("exclude id", hitExcl.length === 1 && hitExcl[0] === "x2");
  const hitTouch = overlappingClipIds(clips, ["V1"], 4, 6);
  check("touching edges do not count", hitTouch.length === 0, hitTouch.join(","));
}

{
  // --- playhead follow gating ---
  check("follow allowed when idle", mayFollowPlayhead(0, 10_000));
  check("follow paused right after scroll", !mayFollowPlayhead(9_500, 10_000));
  check("follow resumes after 3s", mayFollowPlayhead(6_999, 10_000));
  check("follow resumes exactly at 3s", mayFollowPlayhead(7_000, 10_000));
}

{
  // --- speed clamp ---
  check("clamp low", clampClipSpeed(0.1) === 0.25);
  check("clamp high", clampClipSpeed(10) === 4);
  check("clamp passthrough", clampClipSpeed(1.5) === 1.5);
  check("clamp NaN -> 1", clampClipSpeed(NaN) === 1);
}

console.log(`\neditor5-ui: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
