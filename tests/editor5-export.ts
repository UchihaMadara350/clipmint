/**
 * ClipMint 5.0 export/audio tests: loudness math (RMS->LUFS approximation),
 * 4K/2160p export presets, enhance-speech preset params.
 * Bundled with esbuild and run under node (no DOM).
 */
import {
  TARGET_LOUDNESS_LUFS,
  applyGainDb,
  gainForTarget,
  measureIntegratedLoudness,
  type LoudnessBuffer,
} from "../components/editor/loudness";
import { MP4_QUALITIES } from "../components/editor/exporter";
import { RESOLUTIONS } from "../components/editor/ExportDialog";
import { applyEnhanceSpeech } from "../components/editor/AudioFx";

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

/** Fake a stereo/mono buffer with the given channel data. */
function fakeBuffer(channels: Float32Array[]): LoudnessBuffer {
  return {
    numberOfChannels: channels.length,
    getChannelData: (c: number) => channels[c],
  };
}

/** Full-scale sine, exactly N integer cycles so RMS = amp / sqrt(2). */
function fullScaleSine(seconds = 1, freq = 1000, amp = 1): Float32Array {
  const sr = 48000;
  const n = Math.floor(seconds * sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / sr);
  return out;
}

{
  // --- gainForTarget math ---
  check("gain -20 -> -14 is +6dB", gainForTarget(-20, -14) === 6, `${gainForTarget(-20, -14)}`);
  check(
    "gain default target is -14",
    gainForTarget(-14) === 0 && TARGET_LOUDNESS_LUFS === -14,
    `${gainForTarget(-14)}`,
  );
  check("gain -6 -> -14 is -8dB", gainForTarget(-6, -14) === -8, `${gainForTarget(-6, -14)}`);
  check("gain clamps at +24dB", gainForTarget(-100, -14) === 24, `${gainForTarget(-100, -14)}`);
  check("gain clamps at -24dB", gainForTarget(20, -14) === -24, `${gainForTarget(20, -14)}`);
  check("gain silence -> 0dB", gainForTarget(-Infinity) === 0, `${gainForTarget(-Infinity)}`);
  check("gain NaN -> 0dB", gainForTarget(NaN) === 0, `${gainForTarget(NaN)}`);
}

{
  // --- RMS -> LUFS approximation sanity ---
  // Full-scale sine: RMS = 1/sqrt(2) -> 20*log10(0.7071) - 0.691 = -3.7014 LUFS
  // (true BS.1770 reads ~-3.01; the 0.69 dB gap is the skipped K-filter lift).
  const stereo = fakeBuffer([fullScaleSine(), fullScaleSine()]);
  const lufs = measureIntegratedLoudness(stereo);
  check("full-scale sine ~ -3.70 LUFS", approx(lufs, -3.7014, 0.05), `${lufs}`);

  // Sine at -20 dBFS RMS: amplitude 0.1*sqrt(2) -> -20.691 LUFS.
  const quiet = fakeBuffer([fullScaleSine(1, 1000, 0.1 * Math.SQRT2)]);
  const lufsQ = measureIntegratedLoudness(quiet);
  check("-20dBFS sine ~ -20.69 LUFS", approx(lufsQ, -20.6914, 0.05), `${lufsQ}`);

  // Gain round-trip: normalizing the quiet mix lands on target.
  const g = gainForTarget(lufsQ, -14);
  const scaled = fakeBuffer([fullScaleSine(1, 1000, 0.1 * Math.SQRT2)]);
  applyGainDb(scaled, g);
  const after = measureIntegratedLoudness(scaled);
  check("normalize round-trip hits -14", approx(after, -14, 0.05), `${after}`);

  // Silence / degenerate inputs.
  const silence = fakeBuffer([new Float32Array(480), new Float32Array(480)]);
  check("silence -> -Infinity", measureIntegratedLoudness(silence) === -Infinity);
  const empty: LoudnessBuffer = { numberOfChannels: 0, getChannelData: () => new Float32Array(0) };
  check("empty -> -Infinity", measureIntegratedLoudness(empty) === -Infinity);
}

{
  // --- 2160p export presets ---
  const ultra = MP4_QUALITIES.find((q) => q.id === "ultra");
  check("ultra quality preset exists", ultra !== undefined);
  if (ultra) {
    check(
      "ultra video bitrate 35-45 Mbps",
      ultra.video >= 35_000_000 && ultra.video <= 45_000_000,
      `${ultra.video}`,
    );
    check("ultra audio bitrate 320k", ultra.audio === 320_000, `${ultra.audio}`);
  }
  const res4k = RESOLUTIONS.find((r) => r.id === "2160p");
  check("2160p resolution exists", res4k !== undefined);
  if (res4k) {
    check("2160p is 3840x2160", res4k.width === 3840 && res4k.height === 2160, `${res4k.width}x${res4k.height}`);
  }
  check("1080p still present", RESOLUTIONS.some((r) => r.id === "1080p" && r.width === 1920));
}

{
  // --- enhance-speech preset params ---
  const fx = applyEnhanceSpeech([]);
  check("preset creates 3 instances", fx.length === 3, `${fx.length}`);
  check("all enabled", fx.every((f) => f.enabled));
  const gate = fx.find((f) => f.type === "gate")!;
  const eq = fx.find((f) => f.type === "eq")!;
  const comp = fx.find((f) => f.type === "compressor")!;
  check("gate threshold -50", gate.params.threshold === -50, `${gate.params.threshold}`);
  check("gate fast attack 0.003", gate.params.attack === 0.003, `${gate.params.attack}`);
  check("eq low -8 rumble cut", eq.params.low === -8, `${eq.params.low}`);
  check("eq mid +3 presence", eq.params.mid === 3, `${eq.params.mid}`);
  check("eq high +4 clarity", eq.params.high === 4, `${eq.params.high}`);
  check("comp threshold -20", comp.params.threshold === -20, `${comp.params.threshold}`);
  check("comp ratio 4:1", comp.params.ratio === 4, `${comp.params.ratio}`);
  check("comp gentle attack 0.02", comp.params.attack === 0.02, `${comp.params.attack}`);
  check("comp knee 12", comp.params.knee === 12, `${comp.params.knee}`);

  // Existing chain: same-type instances are retuned in place, not duplicated.
  const before = applyEnhanceSpeech([]);
  const disabled = before.map((f) =>
    f.type === "eq" ? { ...f, enabled: false, params: { ...f.params, low: 5 } } : f,
  );
  const eqId = disabled.find((f) => f.type === "eq")!.id;
  const again = applyEnhanceSpeech(disabled);
  check("idempotent: still 3", again.length === 3, `${again.length}`);
  const eq2 = again.find((f) => f.type === "eq")!;
  check("existing eq retuned", eq2.params.low === -8 && eq2.id === eqId, `${eq2.params.low}`);
  check("existing eq re-enabled", eq2.enabled === true);
}

console.log(`\neditor5-export: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
