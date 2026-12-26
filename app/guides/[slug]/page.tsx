import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import SponsoredSection from "@/components/SponsoredSection";
import { site } from "@/lib/site";
import { guides, getGuide, type GuideBlock } from "../guides";

export async function generateStaticParams() {
  return guides.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) return {};
  return {
    title: guide.title,
    description: guide.description,
    keywords: guide.keywords,
    alternates: { canonical: `${site.url}/guides/${guide.slug}` },
    openGraph: {
      type: "article",
      url: `${site.url}/guides/${guide.slug}`,
      siteName: site.name,
      title: guide.title,
      description: guide.description,
      publishedTime: guide.date,
      images: [
        {
          url: `${site.url}/og-image.png`,
          width: 1200,
          height: 630,
          alt: guide.h1,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: guide.title,
      description: guide.description,
      images: [`${site.url}/og-image.png`],
    },
  };
}

export default async function GuidePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) notFound();

  const related = guides.filter((g) => g.slug !== guide.slug);
  const url = `${site.url}/guides/${guide.slug}`;
  const midBlock = Math.floor(guide.blocks.length / 2);

  /** Renders one article block — content untouched, just factored out. */
  const renderBlock = (b: GuideBlock, key: string) =>
    b.kind === "h2" ? (
      <h2
        key={key}
        className="mt-10 text-2xl font-extrabold tracking-tight text-slate-900"
      >
        {b.text}
      </h2>
    ) : b.kind === "ol" ? (
      <ol key={key} className="mt-4 list-decimal space-y-3 pl-6 text-slate-600">
        {b.items?.map((item, j) => (
          <li key={j} className="leading-relaxed">
            {item}
          </li>
        ))}
      </ol>
    ) : (
      <p key={key} className="mt-4 leading-relaxed text-slate-600">
        {b.text}
      </p>
    );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
        <Link href="/" className="hover:text-rose-700 hover:underline">
          Home
        </Link>
        <span className="mx-2">/</span>
        <Link href="/guides" className="hover:text-rose-700 hover:underline">
          Guides
        </Link>
        <span className="mx-2">/</span>
        <span className="text-slate-700">{guide.h1}</span>
      </nav>

      <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
        {guide.h1}
      </h1>
      <p className="mt-2 text-sm text-slate-400">
        {new Date(guide.date).toLocaleDateString("en-IN", {
          year: "numeric",
          month: "long",
          day: "numeric",
        })}{" "}
        · {Math.max(4, Math.round(guide.blocks.length / 1.6))} min read
      </p>

      <p className="mt-6 text-lg leading-relaxed text-slate-700">{guide.intro}</p>

      <div className="mt-8">
        <SponsoredSection slot={`clipmint-guide-${guide.slug}`} />
      </div>

      <article className="mt-8">
        {guide.blocks.map((b, i) => (
          <Fragment key={i}>
            {i === midBlock && (
              <SponsoredSection slot="clipmint-guide-mid" className="my-10" />
            )}
            {renderBlock(b, `block-${i}`)}
          </Fragment>
        ))}
      </article>

      <div className="mt-12 rounded-2xl bg-rose-50 p-8 text-center">
        <h2 className="text-xl font-extrabold text-slate-900">
          Do it right now — free
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
          Everything in this guide works in ClipMint&apos;s online editor. No
          signup, no watermark on your exports, and your videos never leave
          your device.
        </p>
        <Link
          href="/editor"
          className="mt-5 inline-block rounded-2xl bg-rose-600 px-8 py-3.5 text-base font-bold text-white shadow-lg shadow-rose-200 transition hover:bg-rose-700"
        >
          Open the free video editor
        </Link>
      </div>

      <section className="mt-12">
        <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Frequently asked questions
        </h2>
        <div className="mt-6 space-y-4">
          {guide.faqs.map((f) => (
            <details
              key={f.q}
              className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <summary className="cursor-pointer list-none text-base font-semibold text-slate-900 marker:hidden [&::-webkit-details-marker]:hidden">
                <span className="flex items-center justify-between gap-4">
                  {f.q}
                  <span className="text-rose-600 transition group-open:rotate-45">
                    +
                  </span>
                </span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
          More guides
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {related.map((g) => (
            <Link
              key={g.slug}
              href={`/guides/${g.slug}`}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md"
            >
              <h3 className="text-base font-bold text-slate-900">{g.h1}</h3>
              <span className="mt-2 inline-block text-sm font-semibold text-rose-700">
                Read the guide →
              </span>
            </Link>
          ))}
        </div>
        <p className="mt-6 text-sm text-slate-500">
          Or explore{" "}
          <Link href="/features" className="font-medium text-rose-700 hover:underline">
            all editor features
          </Link>{" "}
          and{" "}
          <Link href="/" className="font-medium text-rose-700 hover:underline">
            ClipMint&apos;s homepage
          </Link>
          .
        </p>
      </section>

      <SponsoredSection slot="clipmint-guide-bottom" className="mt-12" />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: guide.h1,
            description: guide.description,
            url,
            datePublished: guide.date,
            dateModified: guide.date,
            inLanguage: "en",
            author: {
              "@type": "Organization",
              name: site.name,
              url: site.url,
            },
            publisher: {
              "@type": "Organization",
              name: site.name,
              url: site.url,
            },
          }),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: guide.faqs.map((f) => ({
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
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: site.url },
              {
                "@type": "ListItem",
                position: 2,
                name: "Guides",
                item: `${site.url}/guides`,
              },
              { "@type": "ListItem", position: 3, name: guide.h1, item: url },
            ],
          }),
        }}
      />
    </div>
  );
}
