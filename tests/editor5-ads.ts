/**
 * ClipMint 5.0 ads/monetization pure-logic tests:
 *  - RewardGate state machine (incl. cancel-never-unlocks, double-complete)
 *  - provider fallback selection (AdSense -> honest countdown)
 *  - preview-watermark flag exclusion for offline export
 * Bundled with esbuild and run under node (no DOM).
 */
import {
  ADS_PER_UNLOCK,
  COUNTDOWN_SECONDS,
  AdSenseRewardedProvider,
  CountdownProvider,
  countdownTick,
  gateProgress,
  gateReducer,
  initialGate,
  selectRewardedProvider,
  type GateModel,
} from "../components/editor/RewardGate";
import {
  disableWatermarkForExport,
  shouldPaintWatermark,
  type WatermarkFlag,
} from "../components/editor/watermark";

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

function run(events: Array<"START" | "AD_COMPLETE" | "AD_SKIPPED" | "CANCEL">): GateModel {
  let s = initialGate();
  for (const e of events) s = gateReducer(s, e);
  return s;
}

/* ---------- state machine ---------- */

check("idle starts at 0/2", gateProgress(initialGate()) === "0/2");
check(
  "START moves idle -> watching",
  run(["START"]).status === "watching" && run(["START"]).watched === 0,
);
check(
  "AD_COMPLETE in idle is a no-op",
  run(["AD_COMPLETE"]).status === "idle" && run(["AD_COMPLETE"]).watched === 0,
);
check(
  "first AD_COMPLETE -> 1/2 still watching",
  run(["START", "AD_COMPLETE"]).status === "watching" &&
    run(["START", "AD_COMPLETE"]).watched === 1 &&
    gateProgress(run(["START", "AD_COMPLETE"])) === "1/2",
);
check(
  "second AD_COMPLETE -> unlocked at 2/2",
  run(["START", "AD_COMPLETE", "AD_COMPLETE"]).status === "unlocked" &&
    gateProgress(run(["START", "AD_COMPLETE", "AD_COMPLETE"])) === "2/2",
);
check(
  "double-complete after unlock cannot double-count",
  run(["START", "AD_COMPLETE", "AD_COMPLETE", "AD_COMPLETE"]).watched === 2 &&
    run(["START", "AD_COMPLETE", "AD_COMPLETE", "AD_COMPLETE"]).status ===
      "unlocked",
);
check(
  "AD_SKIPPED never increments",
  run(["START", "AD_SKIPPED", "AD_SKIPPED"]).watched === 0 &&
    run(["START", "AD_SKIPPED", "AD_SKIPPED"]).status === "watching",
);
check(
  "CANCEL from watching drops to idle, never unlocks",
  run(["START", "AD_COMPLETE", "CANCEL"]).status === "idle" &&
    run(["START", "AD_COMPLETE", "CANCEL"]).watched === 0,
);
check(
  "CANCEL from idle stays idle",
  run(["CANCEL"]).status === "idle",
);
check(
  "unlocked is terminal against CANCEL too",
  run(["START", "AD_COMPLETE", "AD_COMPLETE", "CANCEL"]).status === "unlocked",
);
check("ADS_PER_UNLOCK is 2", ADS_PER_UNLOCK === 2);

/* ---------- countdown tick ---------- */

check("COUNTDOWN_SECONDS is 15", COUNTDOWN_SECONDS === 15);
check("countdown tick decrements", countdownTick(15) === 14);
check("countdown tick floors at 0", countdownTick(1) === 0 && countdownTick(0) === 0);

/* ---------- provider fallback selection ---------- */

const savedEnv = process.env.NEXT_PUBLIC_REWARDED_AD_SLOT;
const savedWindow = (globalThis as Record<string, unknown>).window;
function restoreGlobals(): void {
  if (savedEnv === undefined) delete process.env.NEXT_PUBLIC_REWARDED_AD_SLOT;
  else process.env.NEXT_PUBLIC_REWARDED_AD_SLOT = savedEnv;
  if (savedWindow === undefined) delete (globalThis as Record<string, unknown>).window;
  else (globalThis as Record<string, unknown>).window = savedWindow;
}

delete process.env.NEXT_PUBLIC_REWARDED_AD_SLOT;
check(
  "no env var -> countdown fallback",
  selectRewardedProvider().kind === "countdown",
);
check(
  "AdSenseRewardedProvider unavailable without env/API",
  !AdSenseRewardedProvider.isAvailable(),
);

// Env set but no window -> still countdown (SSR safety).
process.env.NEXT_PUBLIC_REWARDED_AD_SLOT = "1234567890";
delete (globalThis as Record<string, unknown>).window;
check(
  "env set but no window -> countdown",
  selectRewardedProvider().kind === "countdown",
);
check(
  "AdSenseRewardedProvider unavailable without window",
  !AdSenseRewardedProvider.isAvailable(),
);

// Env set but adsbygoogle rewarded API missing -> countdown.
(globalThis as Record<string, unknown>).window = { adsbygoogle: {} };
check(
  "env set but rewarded API missing -> countdown",
  selectRewardedProvider().kind === "countdown",
);

// Env + rewarded API present -> adsense.
(globalThis as Record<string, unknown>).window = {
  adsbygoogle: { rewarded: () => undefined },
};
check(
  "env + rewarded API -> adsense",
  selectRewardedProvider().kind === "adsense",
);
check(
  "AdSenseRewardedProvider available with env+API",
  AdSenseRewardedProvider.isAvailable(),
);
restoreGlobals();

const cp = new CountdownProvider();
check("CountdownProvider kind is countdown", cp.kind === "countdown");
cp.cancel(); // must not throw before show()
check("CountdownProvider cancel-before-show is safe", true);

/* ---------- watermark flag exclusion ---------- */

/** Test double mirroring VideoEngine's private flag + public accessors. */
function makeFlag(on: boolean): WatermarkFlag & { value: boolean } {
  const box = { value: on };
  return {
    get value() {
      return box.value;
    },
    watermarkOn: () => box.value,
    setWatermarkPreview: (v: boolean) => {
      box.value = v;
    },
  };
}

check(
  "shouldPaintWatermark true when flag on",
  shouldPaintWatermark(makeFlag(true)),
);
check(
  "shouldPaintWatermark false when flag off",
  !shouldPaintWatermark(makeFlag(false)),
);

const wmState = makeFlag(true);
const paintedInside = disableWatermarkForExport(wmState, () =>
  shouldPaintWatermark(wmState),
);
check(
  "export path runs with watermark disabled",
  paintedInside === false,
);
check(
  "export path restores flag after (still true for previews)",
  wmState.value === true,
);

const wmOff = makeFlag(false);
disableWatermarkForExport(wmOff, () => undefined);
check(
  "export path keeps a false flag false afterwards",
  wmOff.value === false,
);

let restoredAfterThrow = false;
const wmThrow = makeFlag(true);
try {
  disableWatermarkForExport(wmThrow, () => {
    throw new Error("boom");
  });
} catch {
  restoredAfterThrow = wmThrow.value === true;
}
check("flag restored even when export throws", restoredAfterThrow);

console.log(`\neditor5-ads: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
