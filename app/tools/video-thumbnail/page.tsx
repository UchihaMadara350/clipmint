import type { Metadata } from "next";
import ThumbnailTool from "@/components/tools/ThumbnailTool";
import ToolPage from "@/components/tools/ToolPage";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Video Thumbnail Maker Online Free – Frame Grab",
  description:
    "Grab a thumbnail image from any video online for free: scrub to the perfect frame and download JPG or PNG at YouTube 1280×720, Shorts or native size. No upload.",
  keywords: [
    "video thumbnail maker online",
    "extract thumbnail from video",
    "grab frame from video online",
    "youtube thumbnail from video",
    "video to image frame",
  ],
  alternates: { canonical: `${site.url}/tools/video-thumbnail` },
  openGraph: {
    type: "website",
    url: `${site.url}/tools/video-thumbnail`,
    siteName: site.name,
    title: "Video Thumbnail Maker Online Free – Frame Grab",
    description:
      "Scrub to the perfect frame and download it as a JPG or PNG thumbnail. Everything runs in your browser — nothing is uploaded.",
  },
};

export default function VideoThumbnailPage() {
  return (
    <ToolPage
      path="/tools/video-thumbnail"
      h1="Grab a thumbnail from your video"
      intro="Scrub through your video, pause on the perfect frame, and download it as a JPG or PNG — sized for YouTube, Shorts/Reels, or at native resolution. Your video never leaves your device."
      slot="clipmint-tool-thumbnail"
      howTo={[
        "Drop your video (MP4, MOV, WebM) into the box above, or click to choose it.",
        "Scrub the slider — or play the video and pause — to land on the exact frame you want. The ±0.1s buttons help you dodge blinks and motion blur.",
        "Pick a size (YouTube 1280×720, Shorts/Reels 1080×1920, square, or native) and JPG or PNG, then click “Download thumbnail”.",
      ]}
      faqs={[
        {
          q: "Is my video uploaded anywhere?",
          a: "No. The frame is captured from the video playing in your own browser and saved directly to your downloads. Nothing is transmitted or stored.",
        },
        {
          q: "What size should a YouTube thumbnail be?",
          a: "1280×720 pixels (16:9) is YouTube's recommended thumbnail size. Pick the YouTube preset and your frame is center-cropped to fill it — never stretched. For Shorts and Reels covers, use the 1080×1920 preset.",
        },
        {
          q: "JPG or PNG — which should I choose?",
          a: "JPG gives a much smaller file and is what most platforms prefer for thumbnails. PNG is lossless and better if you plan to edit the image further or need crisp text edges.",
        },
        {
          q: "Why does my thumbnail look blurry?",
          a: "A frame can only be as sharp as the source video. Pause on a still moment rather than fast motion, and use the highest-resolution copy of the video you have. Upscaling a 480p video to 1280×720 will always look soft.",
        },
        {
          q: "Is it free?",
          a: "Yes — no account and no watermark on the image. The site is supported by advertising, which keeps the tools free.",
        },
      ]}
    >
      <ThumbnailTool />
    </ToolPage>
  );
}
