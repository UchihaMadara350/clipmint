import type { Metadata } from "next";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: `Privacy Policy — ${site.name}`,
  description: `Privacy policy for ${site.name}: your videos never leave your device, plus what data we collect, how cookies and Google AdSense advertising are used, and how to contact us.`,
  alternates: { canonical: `${site.url}/privacy` },
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
        Privacy Policy
      </h1>
      <p className="mt-2 text-sm text-slate-500">Last updated: 22 September 2026</p>

      <div className="mt-8 space-y-8 leading-relaxed text-slate-600">
        <section>
          <h2 className="text-xl font-bold text-slate-900">1. What this site does</h2>
          <p className="mt-2">
            {site.name} ({site.url}) is a free online video editor. The editor
            runs entirely in your web browser: when you open a video, it is
            loaded into your browser&apos;s memory on your own device and every
            edit — trimming, transitions, filters, captions, export — is
            computed locally.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-bold text-slate-900">2. Your videos stay yours</h2>
          <p className="mt-2">
            Your videos are <strong className="text-slate-800">never uploaded to our
            servers</strong>, never stored by us, and never shared with anyone.
            We have no access to the videos you edit and no way to retrieve them.
            When you close the tab, they&apos;re gone from memory.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-bold text-slate-900">3. Information we collect</h2>
          <p className="mt-2">
            We do not ask you to create an account and we do not collect your
            name, email address, or the content of your videos. Like most
            websites, our hosting provider may log basic technical information
            (such as IP address, browser type, and pages visited) for security
            and reliability.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-bold text-slate-900">4. Advertising and cookies</h2>
          <p className="mt-2">
            {site.name} is free because it is supported by advertising. We use
            Google AdSense to show ads. Google may use cookies — including the
            DoubleClick cookie — to serve ads based on your visits to this and
            other sites. You can opt out of personalized advertising by visiting{" "}
            <a
              href="https://www.google.com/settings/ads"
              target="_blank"
              rel="noopener"
              className="font-medium text-rose-700 hover:underline"
            >
              Google&apos;s Ads Settings
            </a>
            .
          </p>
          <p className="mt-2">
            If you use an ad blocker, third-party ads are not loaded. In that
            case we may show our own first-party promo cards (for example,
            links to our other free tools), which are served from our own
            domain and do not track you.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-bold text-slate-900">5. Third-party services</h2>
          <p className="mt-2">
            The site is hosted on Vercel and may use Google Fonts. These
            services may receive standard technical data (like your IP address)
            when your browser loads the site, governed by their own privacy
            policies. No video content is ever sent to them.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-bold text-slate-900">6. Children</h2>
          <p className="mt-2">
            {site.name} is not directed at children under 13, and we do not
            knowingly collect personal information from children.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-bold text-slate-900">7. Contact</h2>
          <p className="mt-2">
            Questions about this policy? Email{" "}
            <a
              href={`mailto:${site.contactEmail}`}
              className="font-medium text-rose-700 hover:underline"
            >
              {site.contactEmail}
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
