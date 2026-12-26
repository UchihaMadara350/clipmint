import Link from "next/link";
import SponsoredSection from "@/components/SponsoredSection";
import { site } from "@/lib/site";

export interface ToolFaq {
  q: string;
  a: string;
}

interface ToolPageProps {
  path: string;
  h1: string;
  intro: string;
  slot: string;
  faqs: ToolFaq[];
  howTo: string[];
  children: React.ReactNode;
}

/** Shared shell for standalone tool pages: H1, tool, steps, FAQ + schema. */
export default function ToolPage({ path, h1, intro, slot, faqs, howTo, children }: ToolPageProps) {
  const url = `${site.url}${path}`;
  return (
    <div>
      <section className="mx-auto w-full max-w-4xl px-4 pb-6 pt-14 sm:px-6">
        <h1 className="text-center text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          {h1}
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-center leading-relaxed text-slate-600">{intro}</p>
        <div className="mt-8">{children}</div>
      </section>

      <SponsoredSection slot={slot} />

      <section className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
        <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">How it works</h2>
        <ol className="mt-5 list-decimal space-y-3 pl-6 leading-relaxed text-slate-600">
          {howTo.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="mt-6 leading-relaxed text-slate-600">
          Need more than one quick job? The full{" "}
          <Link href="/editor" className="font-medium text-rose-700 hover:underline">
            ClipMint video editor
          </Link>{" "}
          trims, merges and captions clips on a timeline and exports MP4, GIF or WAV — also free,
          also with no uploads. See{" "}
          <Link href="/tools" className="font-medium text-rose-700 hover:underline">
            all free tools
          </Link>
          .
        </p>
      </section>

      <section className="mx-auto w-full max-w-4xl px-4 pb-14 sm:px-6">
        <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Frequently asked questions
        </h2>
        <div className="mt-6 space-y-4">
          {faqs.map((f) => (
            <details key={f.q} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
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
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: site.url },
              { "@type": "ListItem", position: 2, name: "Tools", item: `${site.url}/tools` },
              { "@type": "ListItem", position: 3, name: h1, item: url },
            ],
          }),
        }}
      />
    </div>
  );
}
