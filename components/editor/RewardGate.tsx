/**
 * RewardGate: post-render unlock gate + its pure logic.
 *
 * The state machine, providers and selection logic below are pure
 * (no DOM) and exported for unit tests. The React shell at the bottom
 * wires them to the UI.
 *
 * Reward policy (strict, AdSense-safe):
 * - Reward is for WATCHING only. Never ask for clicks, never trick clicks,
 *   no fake buttons, no mislabeled CTAs.
 * - Skipped / failed ads never count toward the unlock.
 * - Closing the gate never unlocks — it just cancels.
 * - Ad-block users get SmartAd's first-party promo cards (never a dead end).
 */

/** Number of watched ads required to unlock one download. */
export const ADS_PER_UNLOCK = 2;

/** Seconds per countdown "ad" in the fallback path. */
export const COUNTDOWN_SECONDS = 15;

export interface GateModel {
  watched: 0 | 1 | 2;
  status: "idle" | "watching" | "unlocked";
}

export type GateEvent = "START" | "AD_COMPLETE" | "AD_SKIPPED" | "CANCEL";

export function initialGate(): GateModel {
  return { watched: 0, status: "idle" };
}

/**
 * Pure state machine:
 *   idle --START--> watching --AD_COMPLETE x2--> unlocked
 * AD_SKIPPED never increments. CANCEL always drops back to idle and never
 * unlocks. "unlocked" is terminal (double-complete can't double-count).
 */
export function gateReducer(state: GateModel, event: GateEvent): GateModel {
  switch (state.status) {
    case "idle":
      if (event === "START") return { watched: 0, status: "watching" };
      return state;
    case "watching":
      switch (event) {
        case "AD_COMPLETE": {
          const watched = Math.min(ADS_PER_UNLOCK, state.watched + 1) as
            | 0
            | 1
            | 2;
          return watched >= ADS_PER_UNLOCK
            ? { watched, status: "unlocked" }
            : { watched, status: "watching" };
        }
        case "AD_SKIPPED":
          // Skipped ads don't count — the user can retry or close.
          return state;
        case "CANCEL":
          // Closing never unlocks; it just drops back to idle.
          return initialGate();
        default:
          return state;
      }
    case "unlocked":
      // Terminal state: further events are no-ops.
      return state;
  }
}

/** "0/2", "1/2", "2/2" progress display. */
export function gateProgress(state: GateModel): string {
  return `${state.watched}/${ADS_PER_UNLOCK}`;
}

/** One tick of the visible countdown (pure, for tests + UI). */
export function countdownTick(remainingSeconds: number): number {
  return Math.max(0, remainingSeconds - 1);
}

/* ---------------- rewarded-ad providers ---------------- */

export interface RewardedAdProvider {
  readonly kind: "adsense" | "countdown";
  /** Show one rewarded ad. Exactly one of the callbacks must fire. */
  show(onComplete: () => void, onSkipped: () => void): void;
  /** Abort a pending ad (unmount / cancel). */
  cancel(): void;
}

/**
 * Path A — real AdSense rewarded ads.
 *
 * DEFENSIVE by design: available only when BOTH hold —
 *   1. NEXT_PUBLIC_REWARDED_AD_SLOT is set, and
 *   2. the adsbygoogle rewarded API is present in the browser.
 * Otherwise isAvailable() returns false and the gate falls back to the
 * honest countdown — never a dead end, never a broken promise.
 *
 * NOTE for rishi: rewarded / H5-game ad formats must be ENABLED in his
 * AdSense dashboard before this path can serve. Until then (or if Google
 * changes the API surface), the countdown fallback is what users see.
 * When wiring the real format, verify the rewarded API call against the
 * current AdSense H5-games documentation — the guarded call below is a
 * placeholder probe, not a contract.
 */
export class AdSenseRewardedProvider implements RewardedAdProvider {
  readonly kind = "adsense" as const;

  static isAvailable(): boolean {
    if (typeof window === "undefined") return false;
    if (!process.env.NEXT_PUBLIC_REWARDED_AD_SLOT) return false;
    const ag = (window as unknown as Record<string, unknown>).adsbygoogle;
    if (!ag || typeof ag !== "object") return false;
    // Probe the rewarded API surface (AdSense H5-games rewarded format).
    return (
      typeof (ag as Record<string, unknown>).rewarded === "function"
    );
  }

  show(onComplete: () => void, onSkipped: () => void): void {
    try {
      const slot = process.env.NEXT_PUBLIC_REWARDED_AD_SLOT;
      const ag = (
        window as unknown as {
          adsbygoogle?: {
            rewarded?: (opts: {
              slot: string;
              onRewarded?: () => void;
              onClosed?: () => void;
            }) => void;
          };
        }
      ).adsbygoogle;
      if (!slot || !ag || typeof ag.rewarded !== "function") {
        onSkipped();
        return;
      }
      ag.rewarded({
        slot,
        onRewarded: onComplete,
        onClosed: onSkipped,
      });
    } catch {
      onSkipped();
    }
  }

  cancel(): void {
    // Real rewarded ads dismiss themselves; nothing to abort.
  }
}

/**
 * Path B (default) — honest 15-second countdown shown beside two labeled
 * ad sections. Completing the countdown counts as one ad "watched".
 * Used whenever Path A is unavailable (no env var, no API, ad blockers —
 * SmartAd swaps the sections to first-party promo cards, never a dead end).
 */
export class CountdownProvider implements RewardedAdProvider {
  readonly kind = "countdown" as const;
  private timer: ReturnType<typeof setTimeout> | null = null;

  show(onComplete: () => void, _onSkipped: () => void): void {
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      onComplete();
    }, COUNTDOWN_SECONDS * 1000);
  }

  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

/** Prefer real rewarded ads; fall back to the honest countdown. */
export function selectRewardedProvider(): RewardedAdProvider {
  if (AdSenseRewardedProvider.isAvailable()) {
    return new AdSenseRewardedProvider();
  }
  return new CountdownProvider();
}

/* ---------------- React shell ---------------- */

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import SponsoredSection from "@/components/SponsoredSection";

interface RewardGateProps {
  /** Rendered job name, shown for context. */
  jobName: string;
  /** Called exactly once when both ads are watched — wire this to the download. */
  onUnlock: () => void;
  /** Called when the user closes the gate — must NOT unlock. */
  onCancel: () => void;
}

/**
 * Post-render unlock gate: "Watch 2 short ads to unlock your download".
 *
 * - Path A (AdSense rewarded ads) when NEXT_PUBLIC_REWARDED_AD_SLOT is set
 *   AND the adsbygoogle rewarded API is present; otherwise the honest
 *   15-second countdown with two labeled ad sections (Path B).
 * - Ad-block users see SmartAd's first-party promo cards — never a dead end.
 * - "Close / I'll do this later" is always visible and never unlocks.
 * - Reward is for WATCHING only: no click-bait, no fake buttons.
 */
export default function RewardGate({ jobName, onUnlock, onCancel }: RewardGateProps) {
  const [model, dispatch] = useReducer(gateReducer, initialGate());
  const [seconds, setSeconds] = useState(COUNTDOWN_SECONDS);
  const [note, setNote] = useState<string | null>(null);
  const [adBusy, setAdBusy] = useState(false);
  const unlockedRef = useRef(false);
  const provider = useMemo(() => selectRewardedProvider(), []);

  // Enter the gate.
  useEffect(() => {
    dispatch("START");
  }, []);

  // Countdown path: one provider timer per ad. The visible seconds are
  // display-only and reset with each ad.
  useEffect(() => {
    if (model.status !== "watching" || provider.kind !== "countdown") return;
    setSeconds(COUNTDOWN_SECONDS);
    const id = window.setInterval(() => {
      setSeconds((s) => countdownTick(s));
    }, 1000);
    provider.show(
      () => dispatch("AD_COMPLETE"),
      () => dispatch("AD_SKIPPED"),
    );
    return () => {
      window.clearInterval(id);
      provider.cancel();
    };
  }, [model.status, model.watched, provider]);

  // Unlock exactly once, then hand off to the real download.
  useEffect(() => {
    if (model.status === "unlocked" && !unlockedRef.current) {
      unlockedRef.current = true;
      onUnlock();
    }
  }, [model.status, onUnlock]);

  const close = () => {
    provider.cancel();
    dispatch("CANCEL");
    onCancel();
  };

  const watchRewarded = () => {
    setNote(null);
    setAdBusy(true);
    provider.show(
      () => {
        setAdBusy(false);
        dispatch("AD_COMPLETE");
      },
      () => {
        setAdBusy(false);
        setNote(
          "That ad was skipped or couldn't load — it doesn't count toward your unlock. You can try again, or close and come back later.",
        );
        dispatch("AD_SKIPPED");
      },
    );
  };

  const adIndex = Math.min(model.watched + 1, ADS_PER_UNLOCK);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={close}
    >
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-700 bg-[#1e1e21] p-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Unlock download"
      >
        <h3 className="text-sm font-bold text-white">
          Watch {ADS_PER_UNLOCK} short ads to unlock your download
        </h3>
        <p className="mt-1 truncate text-xs text-zinc-400">{jobName}</p>

        {/* Progress: 0/2 -> 2/2 */}
        <div className="mt-3 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-green-500 transition-all"
              style={{ width: `${(model.watched / ADS_PER_UNLOCK) * 100}%` }}
            />
          </div>
          <span className="text-xs font-bold tabular-nums text-zinc-300">
            {gateProgress(model)}
          </span>
        </div>

        {model.status === "watching" && provider.kind === "countdown" && (
          <div className="mt-4">
            <p className="text-center text-xs font-semibold text-zinc-300">
              Ad {adIndex} of {ADS_PER_UNLOCK} — {seconds}s remaining
            </p>
            <div className="mt-2 space-y-3">
              <SponsoredSection slot="clipmint-export-1" compact />
              <SponsoredSection slot="clipmint-export-2" compact />
            </div>
          </div>
        )}

        {model.status === "watching" && provider.kind === "adsense" && (
          <div className="mt-4 text-center">
            <p className="text-xs text-zinc-400">
              Ad {adIndex} of {ADS_PER_UNLOCK}
            </p>
            <button
              type="button"
              onClick={watchRewarded}
              disabled={adBusy}
              className="mt-3 w-full rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
            >
              {adBusy ? "Loading ad…" : "Watch ad"}
            </button>
            {note && (
              <p className="mt-2 text-[11px] leading-relaxed text-amber-300">
                {note}
              </p>
            )}
          </div>
        )}

        {model.status === "unlocked" && (
          <p className="mt-4 text-center text-xs font-semibold text-green-300">
            Unlocked — your download is starting.
          </p>
        )}

        <p className="mt-3 text-center text-[11px] leading-relaxed text-zinc-500">
          Only fully watched ads count. Skipped or closed ads don&apos;t unlock
          anything.
        </p>

        {/* Always-visible escape hatch: closes WITHOUT unlocking. */}
        <button
          type="button"
          onClick={close}
          className="mt-3 w-full rounded-lg border border-zinc-700 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-800"
        >
          Close / I&apos;ll do this later
        </button>
      </div>
    </div>
  );
}
