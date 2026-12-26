/**
 * Standalone-tools tests: WAV encoding (extract audio), range clamping,
 * cover-crop math (thumbnail), and the locked-track export-audio fix.
 * Bundled with esbuild and run under node (no DOM).
 */
import {
  baseName,
  clampRange,
  coverCropRect,
  encodeWav,
  formatClock,
  wavByteSize,
} from "../lib/tools";
import { trackAudibleInExport } from "../components/editor/audio";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra = ""): void {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  FAIL - ${name}${extra ? ` (${extra})` : ""}`);
  }
}
const approx = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const ascii = (b: Uint8Array, off: number, len: number) =>
  String.fromCharCode(...b.slice(off, off + len));

{
  // --- WAV header + samples (stereo) ---
  const left = new Float32Array([0, 0.5, -0.5, 1]);
  const right = new Float32Array([0, -1, 0.25, -1]);
  const wav = encodeWav([left, right], 48000);
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  check("wav RIFF magic", ascii(wav, 0, 4) === "RIFF");
  check("wav WAVE magic", ascii(wav, 8, 4) === "WAVE");
  check("wav fmt PCM", view.getUint16(20, true) === 1);
  check("wav stereo", view.getUint16(22, true) === 2);
  check("wav sample rate", view.getUint32(24, true) === 48000);
  check("wav byte rate", view.getUint32(28, true) === 48000 * 4);
  check("wav 16-bit", view.getUint16(34, true) === 16);
  check("wav data size", view.getUint32(40, true) === 4 * 4);
  check("wav total size", wav.length === 44 + 16, `${wav.length}`);
  check("wav riff size", view.getUint32(4, true) === 36 + 16);
  check("sample 0.5 -> 16384", view.getInt16(44 + 4, true) === 16384, `${view.getInt16(48, true)}`);
  check("sample -1 -> -32768", view.getInt16(44 + 6, true) === -32768);
  check("sample +1 -> 32767", view.getInt16(44 + 12, true) === 32767);
  check("sample -0.5 -> -16384", view.getInt16(44 + 8, true) === -16384);
}

{
  // --- clamping, mono downmix, trim range ---
  const hot = encodeWav([new Float32Array([2, -2])], 44100);
  const hv = new DataView(hot.buffer, hot.byteOffset, hot.byteLength);
  check("over-range clamps high", hv.getInt16(44, true) === 32767);
  check("over-range clamps low", hv.getInt16(46, true) === -32768);
  check("mono source stays mono", hv.getUint16(22, true) === 1);

  const mono = encodeWav(
    [new Float32Array([1, 0]), new Float32Array([-1, 0.5])],
    48000,
    { mono: true },
  );
  const mv = new DataView(mono.buffer, mono.byteOffset, mono.byteLength);
  check("downmix is 1 channel", mv.getUint16(22, true) === 1);
  check("downmix averages (1 + -1)/2 = 0", mv.getInt16(44, true) === 0);
  check("downmix averages (0 + 0.5)/2", mv.getInt16(46, true) === 8192);

  // 10 frames at 10 Hz = 1s; trim 0.2–0.5s -> frames 2..4 (ceil end = 5)
  const ramp = new Float32Array([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
  const trimmed = encodeWav([ramp], 10, { startSec: 0.2, endSec: 0.5 });
  const tv = new DataView(trimmed.buffer, trimmed.byteOffset, trimmed.byteLength);
  check("trimmed frame count", tv.getUint32(40, true) === 3 * 2, `${tv.getUint32(40, true)}`);
  check("trim starts at 0.2 sample", tv.getInt16(44, true) === Math.round(0.2 * 32767));

  let threw = false;
  try {
    encodeWav([], 48000);
  } catch {
    threw = true;
  }
  check("empty channels throw", threw);
  check(
    "wavByteSize matches encoder",
    wavByteSize(1, 48000, 2) === encodeWav([new Float32Array(48000), new Float32Array(48000)], 48000).length,
  );
}

{
  // --- clampRange / formatClock / baseName ---
  const r1 = clampRange(-5, 999, 60);
  check("range clamps to duration", r1.start === 0 && r1.end === 60);
  const r2 = clampRange(50, 10, 60);
  check("inverted range fixed", r2.end > r2.start && r2.end <= 60, JSON.stringify(r2));
  const r3 = clampRange(NaN, NaN, 30);
  check("NaN range -> full", r3.start === 0 && r3.end === 30);
  check("clock 0", formatClock(0) === "0:00.0");
  check("clock 83.4", formatClock(83.4) === "1:23.4");
  check("baseName strips ext", baseName("my video.mp4") === "my video");
  check("baseName fallback", baseName(".mp4") === "clipmint");
}

{
  // --- coverCropRect (thumbnail sizes) ---
  const wide = coverCropRect(1920, 1080, 1280, 720);
  check("same aspect = full frame", wide.sx === 0 && wide.sy === 0 && wide.sw === 1920 && wide.sh === 1080);
  const tall = coverCropRect(1080, 1920, 1280, 720); // portrait -> landscape thumb
  check("portrait crop width full", tall.sw === 1080 && tall.sx === 0);
  check("portrait crop height 16:9", approx(tall.sh, 607.5), `${tall.sh}`);
  check("portrait crop centered", approx(tall.sy, (1920 - 607.5) / 2));
  const sq = coverCropRect(1920, 1080, 1080, 1080);
  check("square crop from wide", sq.sw === 1080 && sq.sh === 1080 && approx(sq.sx, 420));
  const bad = coverCropRect(0, 0, 1280, 720);
  check("degenerate source safe", bad.sw === 0 && bad.sh === 0);
}

{
  // --- locked-track export fix ---
  check("locked+visible track is audible", trackAudibleInExport({ locked: true, visible: true }) === true);
  check("hidden track is silent", trackAudibleInExport({ locked: false, visible: false }) === false);
  check("locked+hidden is silent", trackAudibleInExport({ locked: true, visible: false }) === false);
  check("missing vis defaults audible", trackAudibleInExport(undefined) === true);
}

console.log(`\ntools: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
