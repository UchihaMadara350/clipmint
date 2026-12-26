import type { Metadata } from "next";
import Link from "next/link";
import SponsoredSection from "@/components/SponsoredSection";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Free Online Video Editor – No Watermark | ClipMint",
  description:
    "Edit videos free in your browser: trim, merge and split clips on a timeline, add transitions, captions and filters, export MP4. No watermark, no signup.",
  alternates: { canonical: site.url },
};

const features = [
  {
    title: "Multi-clip timeline",
    body: "Drag clips to reorder, drag edges to trim, split at the playhead, zoom the timeline — the core of a real editor, in your browser.",
  },
  {
    title: "Crossfade transitions",
    body: "Buttery 0.5-second crossfades between clips (adjustable), rendered live in the preview and baked into your export.",
  },
  {
    title: "Per-clip filters",
    body: "Brightness, contrast, saturation and grayscale sliders plus horizontal flip — applied per clip, previewed in real time.",
  },
  {
    title: "Text captions",
    body: "Add titles and captions with custom size, color and position, timed exactly to the seconds you choose.",
  },
  {
    title: "Speed & volume",
    body: "Slow-mo or speed up any clip (0.25×–4×, with speed ramps) and set per-clip volume, or mute a clip's audio entirely.",
  },
  {
    title: "100% private",
    body: "Your videos are processed entirely on your device. Nothing is uploaded, stored or seen by anyone but you.",
  },
];

const steps = [
  {
    n: "1",
    title: "Drop in your clips",
    body: "Drag and drop video files — or photos, which become 3-second clips — into the media bin. They load instantly and never leave your browser.",
  },
  {
    n: "2",
    title: "Cut it together",
    body: "Arrange clips on the timeline, trim the edges, split at the playhead, add crossfades, filters and captions.",
  },
  {
    n: "3",
    title: "Export MP4",
    body: "Render your edit as MP4 (720p–4K), WebM, animated GIF or WAV audio and download it. No watermark, no account, no catch.",
  },
];

const faqs = [
  {
    q: "Is ClipMint really free?",
    a: "Yes. Every editing feature is free with no account and no watermarks on your exports. The site is supported by advertising, which is why it's free.",
  },
  {
    q: "Are my videos uploaded anywhere?",
    a: "No. All editing happens locally in your web browser. Your video files never leave your device, and we never see or store them.",
  },
  {
    q: "Which formats can I import and export?",
    a: "You can import any video format your browser can play (typically MP4, WebM, MOV) plus JPG/PNG/WebP images as still clips. Export is MP4 (720p to 4K) where your browser supports it, otherwise WebM — plus animated GIF and WAV audio-only export.",
  },
  {
    q: "How long does exporting take?",
    a: "MP4 and GIF exports render frame-by-frame in the background, so they are frame-accurate even with speed ramps and effects; how long they take depends on your device, resolution and timeline length. The quick WebM export captures in real time instead. Keep the tab focused while exporting.",
  },
  {
    q: "Does it work on my phone?",
    a: "The editor is designed for desktop browsers, where there's room for a proper timeline. It opens on mobile, but a larger screen gives a much better editing experience.",
  },
  {
    q: "Can I undo a mistake?",
    a: "Yes — the editor keeps an undo/redo history for timeline edits (add, trim, split, reorder, delete), so you can experiment freely.",
  },
];

export default function HomePage() {
  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-rose-50 via-white to-white">
        <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-16 text-center sm:px-6 sm:pt-24">
          <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-widest text-rose-700">
            Free · No signup · Private by design
          </p>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-extrabold tracking-tight text-slate-900 sm:text-6xl">
            A video editor that lives in your browser
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-slate-600">
            Trim, merge and split clips on a real timeline, add crossfades,
            filters and captions, then export MP4 — right here, right now. Your
            videos never leave your device.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/editor"
              className="w-full rounded-2xl bg-rose-600 px-8 py-4 text-base font-bold text-white shadow-lg shadow-rose-200 transition hover:bg-rose-700 sm:w-auto"
            >
              Open the editor
            </Link>
            <Link
              href="/features"
              className="w-full rounded-2xl border border-slate-300 bg-white px-8 py-4 text-base font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 sm:w-auto"
            >
              See all features
            </Link>
          </div>
          <p className="mt-4 text-xs text-slate-400">
            Works with MP4, WebM, MOV & images · Nothing to install
          </p>
        </div>
      </section>

      {/* Sponsored */}
      <SponsoredSection slot="clipmint-home-top" />

      {/* Feature grid */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          A real editing workflow, zero installs
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">
          Not a toy trimmer — a timeline editor with the tools you actually
          reach for, fast and free.
        </p>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md"
            >
              <h3 className="text-base font-bold text-slate-900">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Use cases */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Made for everyday video jobs
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">
          Whenever the job is &ldquo;cut this, join that, make it look
          decent&rdquo; — ClipMint is the fastest free way to do it online.
        </p>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: "YouTube & Shorts",
              body: "Trim long recordings into tight clips, add titles and captions, and export ready-to-upload MP4s.",
            },
            {
              title: "Online classes",
              body: "Teachers stitch lecture segments together, add on-screen text, and share — no software for students to install.",
            },
            {
              title: "Social media",
              body: "Cut highlights from longer videos, flip or brighten clips, and publish straight to Reels, Shorts or WhatsApp.",
            },
            {
              title: "Small business",
              body: "Product demos, testimonials and promo cuts edited in minutes — with no watermark on your brand's videos.",
            },
          ].map((u) => (
            <div
              key={u.title}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <h3 className="text-base font-bold text-slate-900">{u.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{u.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Edit a video in three steps
        </h2>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {steps.map((s) => (
            <div key={s.n} className="rounded-2xl bg-rose-50 p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-600 text-base font-extrabold text-white">
                {s.n}
              </span>
              <h3 className="mt-4 text-base font-bold text-slate-900">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 text-center">
          <Link
            href="/editor"
            className="inline-block rounded-2xl bg-rose-600 px-8 py-4 text-base font-bold text-white shadow-lg shadow-rose-200 transition hover:bg-rose-700"
          >
            Try it now — it&apos;s free
          </Link>
        </div>
      </section>

      {/* SEO content */}
      <section className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto w-full max-w-4xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Why edit video online with {site.name}?
          </h2>
          <div className="mt-6 space-y-5 leading-relaxed text-slate-600">
            <p>
              Most video jobs are simple: trim the boring bits, stitch a few
              clips together, add a title, maybe fix the brightness. You
              shouldn&apos;t need a multi-gigabyte desktop suite, a subscription
              and a login for that.
            </p>
            <p>
              {site.name} is a lightweight video editor that runs entirely
              inside your web browser. Drop clips onto a timeline, trim and
              rearrange them, smooth the cuts with crossfade transitions, tune
              each clip&apos;s look, add timed captions, and export a finished
              MP4. There&apos;s no signup, no subscription, and no watermark
              stamped on your work.
            </p>
            <h3 className="pt-2 text-lg font-bold text-slate-900">
              Private by design
            </h3>
            <p>
              Many online editors upload your videos to their servers.{" "}
              {site.name} doesn&apos;t — your files are processed locally on
              your own device and never transmitted anywhere. That also means
              no waiting on uploads: a phone-shot clip is ready to edit the
              moment you drop it in.
            </p>
            <h3 className="pt-2 text-lg font-bold text-slate-900">
              How is it free?
            </h3>
            <p>
              {site.name} is supported by advertising, which keeps every
              editing feature free for everyone. You can read exactly how
              advertising works on this site in our{" "}
              <Link href="/privacy" className="font-medium text-rose-700 hover:underline">
                privacy policy
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* Free tools */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Quick free tools
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">
          One-job tools for when you don&apos;t need the full editor — still
          free, still with no uploads.
        </p>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            {
              href: "/tools/extract-audio",
              title: "Extract audio from video",
              body: "Drop in a video, trim the range, download its sound as a lossless WAV file.",
            },
            {
              href: "/tools/video-thumbnail",
              title: "Video thumbnail maker",
              body: "Scrub to the perfect frame and save it as JPG or PNG — YouTube, Shorts or native size.",
            },
            {
              href: "/tools",
              title: "All free tools",
              body: "The editor and every quick tool in one place. Nothing to install, nothing uploaded.",
            },
          ].map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md"
            >
              <h3 className="text-base font-bold text-slate-900 group-hover:text-rose-700">{t.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{t.body}</p>
              <span className="mt-4 inline-block text-sm font-semibold text-rose-700">
                Open tool →
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Guides teaser */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Video editing guides
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">
          Step-by-step how-tos for the most common editing jobs.
        </p>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            {
              href: "/guides/free-online-video-editor-no-watermark",
              title: "Free online video editor with no watermark: the complete guide",
              body: "What \u201cno watermark\u201d really means, how browser editors compare, and how to export clean MP4s.",
            },
            {
              href: "/guides/trim-merge-videos-online",
              title: "How to trim and merge videos online",
              body: "Cut the boring bits, stitch clips together, and smooth the joins \u2014 a practical walkthrough.",
            },
            {
              href: "/guides/add-subtitles-video-online",
              title: "How to add subtitles to a video online",
              body: "Timed captions and subtitles that boost watch time, added in minutes without installing anything.",
            },
          ].map((g) => (
            <Link
              key={g.href}
              href={g.href}
              className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md"
            >
              <h3 className="text-base font-bold text-slate-900 group-hover:text-rose-700">
                {g.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{g.body}</p>
              <span className="mt-4 inline-block text-sm font-semibold text-rose-700">
                Read the guide →
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto w-full max-w-4xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-extrabold tracking-tight text-slate-900">
          Frequently asked questions
        </h2>
        <div className="mt-8 space-y-4">
          {faqs.map((f) => (
            <details
              key={f.q}
              className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <summary className="cursor-pointer list-none text-base font-semibold text-slate-900 marker:hidden [&::-webkit-details-marker]:hidden">
                <span className="flex items-center justify-between gap-4">
                  {f.q}
                  <span className="text-rose-600 transition group-open:rotate-45">+</span>
                </span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Sponsored */}
      <div className="pb-10">
        <SponsoredSection slot="clipmint-home-bottom" />
      </div>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          }),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: site.name,
            url: site.url,
            applicationCategory: "MultimediaApplication",
            operatingSystem: "Web",
            inLanguage: "en",
            isAccessibleForFree: true,
            offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
            featureList:
              "Timeline video editing, Trim and split clips, Merge videos, Crossfade transitions, Text captions and subtitles, Per-clip filters, Speed control, Volume control, MP4/GIF/WAV export with no watermark, Extract audio from video, Video thumbnail maker",
          }),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: "Home",
                item: site.url,
              },
              {
                "@type": "ListItem",
                position: 2,
                name: "Video Editor",
                item: `${site.url}/editor`,
              },
            ],
          }),
        }}
      />
    </div>
  );
}
