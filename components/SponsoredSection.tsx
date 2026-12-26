"use client";

import SmartAd from "@/components/SmartAd";

interface SponsoredSectionProps {
  /** Placement key — shared by the AdSense unit and the promo fallback. */
  slot: string;
  className?: string;
  /** Slim variant for narrow side rails (e.g. the editor panel). */
  compact?: boolean;
}

/**
 * Labeled ad container. Every ad on the site lives inside one of these —
 * no popups, no interstitials, no sticky bars, no floating overlays.
 *
 * The "Advertisement" disclosure is plain text (required); the container
 * itself deliberately avoids any "ad"/"sponsor" substrings in class names
 * so ad-blocker cosmetic filters can't nuke it.
 */
export default function SponsoredSection({
  slot,
  className = "",
  compact = false,
}: SponsoredSectionProps) {
  return (
    <div
      role="complementary"
      aria-label="Advertisement"
      className={
        compact
          ? `w-full ${className}`.trim()
          : `mx-auto w-full max-w-6xl px-4 sm:px-6 ${className}`.trim()
      }
    >
      <p className="mb-1 text-center text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
        Advertisement
      </p>
      <SmartAd slot={slot} />
    </div>
  );
}
