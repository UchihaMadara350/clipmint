/**
 * ClipMint 6.0 tests: new transitions (progress math, easings), GIF export
 * frame-sampling logic, voiceover scheduling logic, title template presets.
 * Bundled with esbuild and run under node (no DOM).
 */
import {
  hash01,
  transitionProgress,
  TRANSITION_DEFS,
  TEXT_ANIMS,
} from "../components/editor/types";
import {
  easeInQuad,
  easeOutBack,
  easeOutCubic,
} from "../components/editor/engine";
import {
  GIF_FPS_OPTIONS,
  GIF_MAX_DURATION,
  gifDurationGuard,
  gifFrameCount,
  gifFrameTimes,
  gifNeedsSizeWarning,
} from "../components/editor/gifExporter";
import {
  cueShouldFire,
  makeVoiceoverCue,
  micErrorMessage,
  pickVoice,
  pickVoiceMime,
  sanitizeVoiceoverSettings,
} from "../components/editor/voiceover";
import {
  TITLE_PRESETS,
  makeIntroClip,
  titlePresetClip,
} from "../components/editor/titleTemplates";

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

{
  // --- transitionProgress: the transition occupies [bStart-dur, bStart) ---
  check("progress at window start is 0", transitionProgress(8, 10, 2) === 0);
  check("progress at bStart is 1", transitionProgress(10, 10, 2) === 1);
  check(
    "progress midpoint is 0.5",
    approx(transitionProgress(9, 10, 2), 0.5),
  );
  check("progress clamps below 0", transitionProgress(0, 10, 2) === 0);
  check("progress clamps above 1", transitionProgress(99, 10, 2) === 1);
  check(
    "progress quarter",
    approx(transitionProgress(8.5, 10, 2), 0.25),
    `${transitionProgress(8.5, 10, 2)}`,
  );
  check("zero duration doesn't NaN", isFinite(transitionProgress(10, 10, 0)));

  // --- hash01: deterministic, in [0,1) ---
  check("hash01 deterministic", hash01(42) === hash01(42));
  check("hash01 varies", hash01(1) !== hash01(2));
  check("hash01 in range", hash01(7) >= 0 && hash01(7) < 1);

  // --- transition defs include the six new presets ---
  const ids = TRANSITION_DEFS.map((d) => d.type);
  for (const t of [
    "whip-pan",
    "zoom-punch",
    "blur-dissolve",
    "flash",
    "spin",
    "glitch",
  ] as const) {
    check(`transition def exists: ${t}`, ids.includes(t));
  }
  check("12 transition defs total", TRANSITION_DEFS.length === 12, `${TRANSITION_DEFS.length}`);

  // --- easings ---
  check("easeOutCubic(0)=0", easeOutCubic(0) === 0);
  check("easeOutCubic(1)=1", easeOutCubic(1) === 1);
  check("easeOutCubic clamps", easeOutCubic(-5) === 0 && easeOutCubic(9) === 1);
  check("easeOutCubic(0.5)>0.5 (fast start)", easeOutCubic(0.5) > 0.5);
  check("easeInQuad(0)=0", easeInQuad(0) === 0);
  check("easeInQuad(1)=1", easeInQuad(1) === 1);
  check("easeInQuad(0.5)=0.25", approx(easeInQuad(0.5), 0.25));
  check("easeOutBack(0)=0", approx(easeOutBack(0), 0));
  check("easeOutBack(1)=1", approx(easeOutBack(1), 1));
  check("easeOutBack overshoots past 1", easeOutBack(0.7) > 1, `${easeOutBack(0.7)}`);
}

{
  // --- GIF frame sampling ---
  check("2s at 12fps = 24 frames", gifFrameCount(2, 12) === 24);
  check("1.5s at 10fps = 15 frames", gifFrameCount(1.5, 10) === 15);
  check("zero duration gives 1 frame", gifFrameCount(0, 12) === 1);
  const times = gifFrameTimes(1, 10);
  check("frame times length", times.length === 10, `${times.length}`);
  check("first frame at t=0", times[0] === 0);
  check("last frame at (n-1)/fps", approx(times[9], 0.9), `${times[9]}`);
  check(
    "frames evenly spaced",
    approx(times[5] - times[4], 0.1),
    `${times[5] - times[4]}`,
  );

  // --- duration guard ---
  check("valid range passes", gifDurationGuard(0, 5) === null);
  check("zero length blocked", gifDurationGuard(2, 2) !== null);
  check("negative blocked", gifDurationGuard(5, 2) !== null);
  check(
    `over ${GIF_MAX_DURATION}s blocked`,
    gifDurationGuard(0, GIF_MAX_DURATION + 1) !== null,
  );
  check(
    `exactly ${GIF_MAX_DURATION}s allowed`,
    gifDurationGuard(0, GIF_MAX_DURATION) === null,
  );
  check("7s warns", gifNeedsSizeWarning(0, 7) === true);
  check("5s doesn't warn", gifNeedsSizeWarning(0, 5) === false);

  // --- fps options are the spec'd set ---
  check(
    "fps options 10/12/15",
    JSON.stringify([...GIF_FPS_OPTIONS]) === JSON.stringify([10, 12, 15]),
  );
}

{
  // --- voiceover settings sanitization ---
  const s = sanitizeVoiceoverSettings({
    text: "  hello  ",
    rate: 9,
    pitch: -2,
    lang: "hi-IN",
  });
  check("text trimmed", s.text === "hello");
  check("rate clamped to 2", s.rate === 2, `${s.rate}`);
  check("pitch clamped to 0", s.pitch === 0, `${s.pitch}`);
  check("lang kept", s.lang === "hi-IN");
  check("long text capped at 2000", sanitizeVoiceoverSettings({ text: "x".repeat(5000) }).text.length === 2000);

  // --- pickVoice ---
  const voices = [
    { voiceURI: "a", name: "A", lang: "en-US" },
    { voiceURI: "b", name: "B", lang: "en-GB" },
    { voiceURI: "c", name: "C", lang: "hi-IN" },
  ];
  check("exact voiceURI wins", pickVoice(voices, "en-US", "b")!.voiceURI === "b");
  check("lang prefix match", pickVoice(voices, "en-AU", null)!.lang === "en-US");
  check("hindi match", pickVoice(voices, "hi-IN", null)!.voiceURI === "c");
  check("no match -> null", pickVoice(voices, "ja-JP", null) === null);
  check("bad voiceURI falls back to lang", pickVoice(voices, "en-US", "zzz")!.voiceURI === "a");

  // --- cue scheduling predicate ---
  const cue = makeVoiceoverCue("cue-1", 5, sanitizeVoiceoverSettings({ text: "hi" }));
  check("cue start kept", cue.start === 5);
  check("fires when playhead reaches start", cueShouldFire(cue, 5, true, false));
  check("fires when playhead passes start", cueShouldFire(cue, 7.3, true, false));
  check("doesn't fire early", !cueShouldFire(cue, 4.9, true, false));
  check("doesn't fire when paused", !cueShouldFire(cue, 6, false, false));
  check("doesn't fire twice per session", !cueShouldFire(cue, 6, true, true));

  // --- mic error messages are honest ---
  check("denied mentions preview-only", micErrorMessage("NotAllowedError").includes("preview-only"));
  check("no-mic mentions microphone", micErrorMessage("NotFoundError").toLowerCase().includes("microphone"));

  // --- mime picking ---
  check(
    "picks first supported",
    pickVoiceMime((m) => m === "audio/webm") === "audio/webm",
  );
  check("empty when none supported", pickVoiceMime(() => false) === "");
}

{
  // --- title presets ---
  check("7+ presets", TITLE_PRESETS.length >= 7, `${TITLE_PRESETS.length}`);
  const ids = TITLE_PRESETS.map((p) => p.id);
  for (const want of [
    "lower-third",
    "typewriter",
    "cinematic",
    "fade-up-quote",
    "bold-banner",
  ]) {
    check(`preset exists: ${want}`, ids.includes(want));
  }

  let n = 0;
  const mk = (p: string) => `t-${++n}-${p}`;
  const clip = titlePresetClip("lower-third", 3.5, mk);
  check("preset clip is text kind", clip.kind === "text");
  check("preset start honored", clip.start === 3.5);
  check("preset duration", clip.out - clip.in === 4, `${clip.out - clip.in}`);
  check("lower-third anim is slide-in", clip.text?.anim === "slide-in");
  check("lower-third has bg", clip.text?.bgEnabled === true);

  const tw = titlePresetClip("typewriter", 0, mk);
  check("typewriter anim set", tw.text?.anim === "typewriter");

  const cin = titlePresetClip("cinematic", 0, mk);
  check("cinematic anim set", cin.text?.anim === "cinematic");

  check("unknown preset throws", (() => {
    try {
      titlePresetClip("nope", 0, mk);
      return false;
    } catch {
      return true;
    }
  })());

  // --- intro clip ---
  const intro = makeIntroClip(mk);
  check("intro is 5s", intro.out - intro.in === 5, `${intro.out - intro.in}`);
  check("intro starts at 0", intro.start === 0);
  check("intro is animated", intro.text?.anim === "cinematic");

  // --- text anim labels cover all anim modes ---
  const animValues = TEXT_ANIMS.map((a) => a.value);
  for (const a of ["none", "fade", "slide-in", "typewriter", "fade-up", "cinematic", "pop"] as const) {
    check(`anim label exists: ${a}`, animValues.includes(a));
  }
}

console.log(`\neditor6: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
