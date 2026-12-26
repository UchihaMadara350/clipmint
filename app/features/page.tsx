import type { Metadata } from "next";
import Link from "next/link";
import SmartAd from "@/components/SmartAd";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Free Video Editor Features – Trim, Captions, MP4",
  description:
    "Everything ClipMint's free online video editor does: timeline editing, trim and split, crossfade transitions, captions, filters and watermark-free MP4 export.",
  keywords: [
    "video editor features",
    "online video editor tools",
    "trim video online",
    "add captions to video",
    "video transitions",
    "export mp4 online",
  ],
  alternates: { canonical: `${site.url}/features` },
};

const groups = [
  {
    title: "Timeline editing",
    items: [
      ["Multi-clip timeline", "Arrange any number of video and image clips in sequence. Drag to reorder, click to select, zoom from 8 to 400 pixels per second."],
      ["Trim", "Drag a clip's edge handles or type exact in/out points in the inspector — frame-accurate to your source media."],
      ["Split at playhead", "Press S (or the split button) to cut the clip under the playhead into two independent clips."],
      ["Undo / redo", "A full history of timeline edits — add, trim, split, reorder, delete — so you can experiment freely."],
    ],
  },
  {
    title: "Polish & motion",
    items: [
      ["Crossfade transitions", "Toggleable crossfades (default 0.5 s, adjustable) smooth every cut, rendered live in the preview and baked into exports."],
      ["Per-clip filters", "Brightness, contrast, saturation and grayscale sliders plus horizontal flip, applied per clip with real-time preview."],
      ["Speed control", "Play any clip from 0.25× to 4×, with keyframed speed ramps — preview and export both honor it."],
      ["Text captions", "Titles and lower-thirds with custom text, size, color and screen position, timed to the exact seconds you choose."],
    ],
  },
  {
    title: "Audio & export",
    items: [
      ["Per-clip volume", "Set volume from 0–100 per clip, or mute a clip's audio entirely. Waveforms drawn on each clip help you see the sound."],
      ["MP4 export", "Render your timeline to MP4 (WebM where the browser requires it) at 720p, 1080p or 4K and download the file. No watermark."],
      ["GIF & WAV export", "Export an animated GIF of any timeline range, or extract the full audio mix as a lossless WAV file — no video render needed for audio."],
      ["Frame-accurate rendering", "MP4 and GIF exports render frame-by-frame through the same engine as the preview, so speed ramps, captions and effects land exactly — what you see is what you get."],
      ["Private by design", "Everything runs on your device. Your videos are never uploaded, stored or seen by anyone but you."],
    ],
  },
];

export default function FeaturesPage() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
      <h1 className="text-center text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
        Everything in the editor
      </h1>
      <p className="mx-auto mt-3 max-w-2xl text-center leading-relaxed text-slate-600">
        {site.name} packs a real editing workflow into a web page — free, with
        no signup and no watermark on your exports.
      </p>

      <div className="mt-10 space-y-10">
        {groups.map((g) => (
          <section key={g.title}>
            <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
              {g.title}
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {g.items.map(([title, body]) => (
                <div
                  key={title}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <h3 className="text-base font-bold text-slate-900">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{body}</p>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="mt-12">
        <SmartAd slot="clipmint-features" />
      </div>

      <div className="mt-10 text-center">
        <Link
          href="/editor"
          className="inline-block rounded-2xl bg-rose-600 px-8 py-4 text-base font-bold text-white shadow-lg shadow-rose-200 transition hover:bg-rose-700"
        >
          Open the editor — it&apos;s free
        </Link>
      </div>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: site.url },
              {
                "@type": "ListItem",
                position: 2,
                name: "Features",
                item: `${site.url}/features`,
              },
            ],
          }),
        }}
      />
    </div>
  );
}
