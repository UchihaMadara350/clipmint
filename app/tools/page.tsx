import type { Metadata } from "next";
import Link from "next/link";
import SponsoredSection from "@/components/SponsoredSection";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Free Video Tools Online – No Upload",
  description:
    "Free browser video tools: extract audio from video as WAV, grab a thumbnail frame, or open the full timeline editor. No upload, no signup, no watermark.",
  keywords: [
    "free video tools online",
    "extract audio from video",
    "video thumbnail maker",
    "online video editor free",
  ],
  alternates: { canonical: `${site.url}/tools` },
};

const tools = [
  {
    href: "/editor",
    title: "Video editor",
    body: "The full timeline editor: trim, merge and split clips, transitions, captions, filters, speed ramps — export MP4, animated GIF or WAV audio.",
  },
  {
    href: "/tools/extract-audio",
    title: "Extract audio from video",
    body: "Drop in a video, trim the range, and download its sound as a lossless WAV file. Perfect for lectures, interviews and music.",
  },
  {
    href: "/tools/video-thumbnail",
    title: "Video thumbnail maker",
    body: "Scrub to the perfect frame and download it as JPG or PNG — YouTube 1280×720, Shorts/Reels, square or native size.",
  },
];

export default function ToolsPage() {
  return (
    <div>
      <section className="mx-auto w-full max-w-5xl px-4 pb-10 pt-14 sm:px-6">
        <h1 className="text-center text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free video tools, right in your browser
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-center leading-relaxed text-slate-600">
          Every tool runs on your own device — your files are never uploaded. No signup, no
          watermark, no installs.
        </p>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {tools.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md"
            >
              <h2 className="text-base font-bold text-slate-900 group-hover:text-rose-700">{t.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{t.body}</p>
              <span className="mt-4 inline-block text-sm font-semibold text-rose-700">
                Open tool →
              </span>
            </Link>
          ))}
        </div>
      </section>
      <div className="pb-12">
        <SponsoredSection slot="clipmint-tools" />
      </div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: site.url },
              { "@type": "ListItem", position: 2, name: "Tools", item: `${site.url}/tools` },
            ],
          }),
        }}
      />
    </div>
  );
}
