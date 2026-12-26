import type { Metadata } from "next";
import Link from "next/link";
import SponsoredSection from "@/components/SponsoredSection";
import { site } from "@/lib/site";
import { guides } from "./guides";

export const metadata: Metadata = {
  title: "Video Editing Guides – Tips & How-Tos",
  description:
    "Free video editing guides: edit video online with no watermark, trim and merge clips, add subtitles — step-by-step tutorials for ClipMint's free editor.",
  keywords: [
    "video editing guides",
    "how to edit video online",
    "video editing tutorial",
    "trim video guide",
    "add subtitles guide",
  ],
  alternates: { canonical: `${site.url}/guides` },
};

export default function GuidesPage() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
      <h1 className="text-center text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
        Video editing guides
      </h1>
      <p className="mx-auto mt-3 max-w-2xl text-center leading-relaxed text-slate-600">
        Practical, step-by-step tutorials for the most common video jobs — all
        doable free in your browser with{" "}
        <Link href="/editor" className="font-medium text-rose-700 hover:underline">
          ClipMint&apos;s online editor
        </Link>
        .
      </p>

      <div className="mt-10 grid gap-5 md:grid-cols-3">
        {guides.map((g) => (
          <Link
            key={g.slug}
            href={`/guides/${g.slug}`}
            className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md"
          >
            <h2 className="text-lg font-bold text-slate-900 group-hover:text-rose-700">
              {g.h1}
            </h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
              {g.description}
            </p>
            <span className="mt-4 inline-block text-sm font-semibold text-rose-700">
              Read the guide →
            </span>
          </Link>
        ))}
      </div>

      <SponsoredSection slot="clipmint-guide-mid" className="mt-12" />

      <div className="mt-10 rounded-2xl bg-rose-50 p-8 text-center">
        <h2 className="text-xl font-extrabold text-slate-900">
          Ready to try it yourself?
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
          Every technique in these guides works in ClipMint&apos;s free editor —
          no signup, no watermark, your files never leave your device.
        </p>
        <Link
          href="/editor"
          className="mt-5 inline-block rounded-2xl bg-rose-600 px-8 py-3.5 text-base font-bold text-white shadow-lg shadow-rose-200 transition hover:bg-rose-700"
        >
          Open the free editor
        </Link>
      </div>

      <SponsoredSection slot="clipmint-guide-bottom" className="mt-12" />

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
                name: "Guides",
                item: `${site.url}/guides`,
              },
            ],
          }),
        }}
      />
    </div>
  );
}
