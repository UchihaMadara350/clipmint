import type { Metadata } from "next";
import Link from "next/link";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: `About — ${site.name}`,
  description: `About ${site.name}: a free online video editor that runs entirely in your browser. Your videos never leave your device.`,
  alternates: { canonical: `${site.url}/about` },
};

export default function AboutPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
        About {site.name}
      </h1>
      <div className="mt-6 space-y-5 leading-relaxed text-slate-600">
        <p>
          {site.name} is a free online video editor built for quick, everyday
          edits: trim the boring bits, stitch clips together, smooth the cuts
          with crossfades, add titles, and export a finished MP4 — all inside
          your web browser.
        </p>
        <p>
          It&apos;s part of a small family of free browser tools:{" "}
          <a
            href="https://toolmint-tools.vercel.app"
            target="_blank"
            rel="noopener"
            className="font-medium text-rose-700 hover:underline"
          >
            ToolMint
          </a>{" "}
          (calculators & converters),{" "}
          <a
            href="https://pdfmint-tools.vercel.app"
            target="_blank"
            rel="noopener"
            className="font-medium text-rose-700 hover:underline"
          >
            PDFMint
          </a>{" "}
          (PDF tools), and{" "}
          <a
            href="https://pixelmint-tools.vercel.app"
            target="_blank"
            rel="noopener"
            className="font-medium text-rose-700 hover:underline"
          >
            PixelMint
          </a>{" "}
          (photo editor). Each one runs entirely on your device — nothing you
          open is ever uploaded anywhere.
        </p>
        <h2 className="pt-2 text-xl font-bold text-slate-900">How it stays free</h2>
        <p>
          {site.name} is supported by advertising. If you run an ad blocker,
          you&apos;ll see our own first-party promo cards instead of
          third-party ads — and whitelisting the site in your blocker is the
          simplest way to keep every feature free. There are no accounts, no
          subscriptions, and no watermarks on your exports.
        </p>
        <h2 className="pt-2 text-xl font-bold text-slate-900">Contact</h2>
        <p>
          Found a bug or want a feature?{" "}
          <Link href="/contact" className="font-medium text-rose-700 hover:underline">
            Send us a message
          </Link>{" "}
          or email{" "}
          <a
            href={`mailto:${site.contactEmail}`}
            className="font-medium text-rose-700 hover:underline"
          >
            {site.contactEmail}
          </a>
          .
        </p>
      </div>
    </div>
  );
}
