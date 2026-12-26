import type { MetadataRoute } from "next";
import { site } from "@/lib/site";
import { guides } from "./guides/guides";

const pages = [
  { path: "", priority: 1, changeFrequency: "weekly" as const },
  { path: "/editor", priority: 0.95, changeFrequency: "weekly" as const },
  { path: "/features", priority: 0.8, changeFrequency: "monthly" as const },
  { path: "/tools", priority: 0.85, changeFrequency: "weekly" as const },
  { path: "/tools/extract-audio", priority: 0.8, changeFrequency: "monthly" as const },
  { path: "/tools/video-thumbnail", priority: 0.8, changeFrequency: "monthly" as const },
  { path: "/guides", priority: 0.85, changeFrequency: "weekly" as const },
  ...guides.map((g) => ({
    path: `/guides/${g.slug}`,
    priority: 0.75,
    changeFrequency: "monthly" as const,
  })),
  { path: "/about", priority: 0.5, changeFrequency: "yearly" as const },
  { path: "/privacy", priority: 0.5, changeFrequency: "yearly" as const },
  { path: "/contact", priority: 0.5, changeFrequency: "yearly" as const },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = site.url.replace(/\/$/, "");
  const now = new Date();
  return pages.map((p) => ({
    url: `${base}${p.path}`,
    lastModified: now,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));
}
