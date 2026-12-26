/**
 * Preview-watermark guard for the editor's video engine.
 *
 * The faint "ClipMint preview" overlay is an anti-rip deterrent drawn ONLY
 * on the interactive preview. Offline export (MP4 render queue) must stay
 * perfectly clean, so VideoEngine.renderFrameAccurate() wraps its internal
 * this.render() call with disableWatermarkForExport() and restores the
 * previous flag value afterwards — even on throw.
 *
 * Pure functions, no DOM: unit-testable in node.
 */

/**
 * Minimal accessor surface the guard needs. VideoEngine keeps its
 * `watermarkPreview` flag private and satisfies this via two tiny methods.
 */
export interface WatermarkFlag {
  watermarkOn(): boolean;
  setWatermarkPreview(on: boolean): void;
}

/** True when the preview watermark should be painted on this frame. */
export function shouldPaintWatermark(flag: WatermarkFlag): boolean {
  return flag.watermarkOn();
}

/**
 * Runs fn with the preview watermark disabled, then restores the previous
 * flag value (try/finally, so exceptions can't leak a disabled watermark
 * into later previews — or a stray watermark into an export).
 */
export function disableWatermarkForExport<T>(flag: WatermarkFlag, fn: () => T): T {
  const prev = flag.watermarkOn();
  flag.setWatermarkPreview(false);
  try {
    return fn();
  } finally {
    flag.setWatermarkPreview(prev);
  }
}
