import type { Metadata } from "next";
import ExtractAudioTool from "@/components/tools/ExtractAudioTool";
import ToolPage from "@/components/tools/ToolPage";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Extract Audio from Video Online Free – WAV",
  description:
    "Extract audio from a video online for free: drop in an MP4, MOV or WebM, trim the range, download lossless WAV. No upload, no signup, no watermark.",
  keywords: [
    "extract audio from video online",
    "video to audio converter",
    "extract sound from video free",
    "mp4 to wav online",
    "video to wav",
  ],
  alternates: { canonical: `${site.url}/tools/extract-audio` },
  openGraph: {
    type: "website",
    url: `${site.url}/tools/extract-audio`,
    siteName: site.name,
    title: "Extract Audio from Video Online Free – WAV",
    description:
      "Drop in a video, trim the range, download the audio as WAV. Everything runs in your browser — nothing is uploaded.",
  },
};

export default function ExtractAudioPage() {
  return (
    <ToolPage
      path="/tools/extract-audio"
      h1="Extract audio from video, free"
      intro="Pull the sound out of any video and save it as a lossless WAV file — lectures, interviews, music, voice notes. It all happens in your browser, so your file is never uploaded anywhere."
      slot="clipmint-tool-extract-audio"
      howTo={[
        "Drop your video (MP4, MOV, WebM) or audio file into the box above, or click to choose it.",
        "Optionally set a start and end time in seconds to extract only part of the audio, and tick Mono if you want a smaller file.",
        "Click “Download WAV audio”. The file is created on your device and saved straight to your downloads.",
      ]}
      faqs={[
        {
          q: "Is my video uploaded to a server?",
          a: "No. The audio is decoded and written to a WAV file entirely inside your web browser. Your file never leaves your device, which also means there is no upload wait and no file-size queue.",
        },
        {
          q: "Why WAV instead of MP3?",
          a: "WAV is lossless — you get the full-quality audio exactly as decoded, with no extra compression. It plays everywhere and is the best starting point if you plan to edit the audio further. The trade-off is a larger file; mono mode halves the size.",
        },
        {
          q: "Which formats can I extract audio from?",
          a: "Anything your browser can decode: typically MP4, MOV and WebM video, plus MP3 and WAV audio. Some MKV or AVI files use codecs browsers cannot read — if extraction fails, convert the file to MP4 first or try Chrome/Edge on desktop.",
        },
        {
          q: "Can I extract only part of the audio?",
          a: "Yes. Set the From and To times in seconds before downloading and only that range is written to the WAV file.",
        },
        {
          q: "Is it really free?",
          a: "Yes — no account, no watermark, no limits imposed by us. The site is supported by advertising, which is why the tools are free.",
        },
      ]}
    >
      <ExtractAudioTool />
    </ToolPage>
  );
}
