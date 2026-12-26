import type { Metadata } from "next";
import Editor from "@/components/editor/Editor";
import SmartAd from "@/components/SmartAd";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Online Video Editor Free – No Watermark",
  description:
    "Edit videos free in your browser: trim, split and merge clips on a timeline, add transitions, captions, filters and export MP4. No watermark, no signup.",
  keywords: [
    "free online video editor",
    "trim video online",
    "merge videos online",
    "split video online",
    "add captions to video online",
    "video transitions online",
    "export mp4 online",
    "no watermark video editor",
  ],
  alternates: { canonical: `${site.url}/editor` },
};

export default function EditorPage() {
  return (
    <div>
      <Editor />
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <SmartAd slot="clipmint-editor-bottom" />
      </div>
    </div>
  );
}
