import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { site } from "@/lib/site";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: "Free Online Video Editor – No Watermark | ClipMint",
    template: `%s | ${site.name}`,
  },
  description:
    "ClipMint is a free online video editor: trim, merge and split clips on a timeline, add transitions, captions and filters, export MP4. No watermark, no signup.",
  keywords: [
    "free online video editor",
    "online video editor no watermark",
    "edit video online free",
    "trim video online",
    "merge videos online",
    "split video online",
    "add captions to video online",
    "add subtitles to video online",
    "video cutter online",
    "no signup video editor",
  ],
  openGraph: {
    type: "website",
    url: site.url,
    siteName: site.name,
    title: "Free Online Video Editor – No Watermark | ClipMint",
    description:
      "Trim, merge and split videos on a timeline, add transitions, captions and filters, export MP4 — free in your browser, no watermark, no signup.",
    images: [{ url: `${site.url}/og-image.png`, width: 1200, height: 630, alt: "ClipMint — free online video editor, no watermark" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Free Online Video Editor – No Watermark | ClipMint",
    description:
      "Trim, merge and split videos on a timeline, add transitions, captions and filters, export MP4 — free in your browser, no watermark, no signup.",
    images: [`${site.url}/og-image.png`],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

const ADSENSE_CLIENT = process.env.NEXT_PUBLIC_ADSENSE_CLIENT;
const GSC_VERIFICATION = process.env.NEXT_PUBLIC_GSC_VERIFICATION;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {GSC_VERIFICATION && (
          <meta name="google-site-verification" content={GSC_VERIFICATION} />
        )}
        {ADSENSE_CLIENT && (
          <script
            async
            src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`}
            crossOrigin="anonymous"
          />
        )}
      </head>
      <body className="flex min-h-full flex-col bg-white font-sans text-slate-900">
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization",
                  "@id": `${site.url}/#organization`,
                  name: site.name,
                  url: site.url,
                  email: site.contactEmail,
                },
                {
                  "@type": "WebSite",
                  "@id": `${site.url}/#website`,
                  url: site.url,
                  name: site.name,
                  publisher: { "@id": `${site.url}/#organization` },
                  inLanguage: "en",
                },
              ],
            }),
          }}
        />
      </body>
    </html>
  );
}
