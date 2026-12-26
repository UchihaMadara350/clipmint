export interface GuideBlock {
  kind: "h2" | "p" | "ol";
  text?: string;
  items?: string[];
}

export interface GuideFaq {
  q: string;
  a: string;
}

export interface Guide {
  slug: string;
  title: string;
  description: string;
  keywords: string[];
  h1: string;
  date: string;
  intro: string;
  blocks: GuideBlock[];
  faqs: GuideFaq[];
}

export const guides: Guide[] = [
  {
    slug: "free-online-video-editor-no-watermark",
    title: "No Watermark Video Editor Online – Free Guide",
    description:
      "Free online video editor with no watermark? Learn what no-watermark really means, how to spot the catch, and how to export clean MP4s in your browser.",
    keywords: [
      "free online video editor no watermark",
      "video editor without watermark",
      "free video editor no watermark online",
      "export video without watermark",
    ],
    h1: "Free online video editor with no watermark: the complete guide",
    date: "2026-09-22",
    intro:
      "A watermark is the logo or text stamp that many \u201cfree\u201d video editors burn into the corner of your exported video. It screams \u201cmade with the free version\u201d \u2014 and removing it usually means paying. This guide explains what a genuinely no-watermark editor looks like, how to tell marketing claims from reality, and how to edit and export a clean, professional video entirely in your browser.",
    blocks: [
      {
        kind: "h2",
        text: "What \u201cno watermark\u201d actually means",
      },
      {
        kind: "p",
        text: "\u201cNo watermark\u201d should mean exactly what it says: the video file you download contains only your footage, your titles and your edits \u2014 nothing stamped on top by the tool. Some editors claim to be watermark-free but add a small logo on longer exports, on HD exports, or after a trial period ends. The honest test is simple: export a finished video and watch the corners. If anything appears that you did not put there yourself, it is not a no-watermark editor.",
      },
      {
        kind: "h2",
        text: "Why most free editors add watermarks",
      },
      {
        kind: "p",
        text: "Running an online video editor costs real money: servers to process uploads, storage for projects, and bandwidth for downloads. Watermarks are the business model \u2014 the free tier advertises the paid tier. There is nothing wrong with that, but it means \u201cfree\u201d usually comes with an asterisk. Tools that process video in your browser instead of on their servers have far lower costs, which is why a browser-based editor like ClipMint can afford to skip the watermark entirely and stay free through advertising instead.",
      },
      {
        kind: "h2",
        text: "How to spot the catch before you invest your time",
      },
      {
        kind: "p",
        text: "Before editing a whole project in a new tool, check four things. First, export a 10-second test clip and inspect it \u2014 this takes a minute and saves hours. Second, read the pricing page for phrases like \u201cwatermark removed\u201d on paid plans, which tells you the free plan has one. Third, check export limits: some tools are watermark-free only below a certain resolution or duration. Fourth, look at where your files go \u2014 tools that upload your footage to a server are the ones most likely to monetize the export step.",
      },
      {
        kind: "h2",
        text: "Editing a watermark-free video in your browser",
      },
      {
        kind: "p",
        text: "Here is the full workflow in ClipMint, a free online editor that never stamps your exports:",
      },
      {
        kind: "ol",
        items: [
          "Open the editor and drag your video files into the media bin. They load locally \u2014 nothing is uploaded.",
          "Drag clips onto the timeline in order. Drag the edges to trim, or press S to split a clip at the playhead.",
          "Add crossfade transitions between clips and timed text captions where you need titles.",
          "Tune each clip if needed: brightness, contrast, saturation, or a horizontal flip.",
          "Choose 720p or 1080p and hit export. The video renders in your browser and downloads as an MP4 file.",
          "Play the downloaded file and check every corner. What you see is exactly what you made \u2014 no watermark, ever.",
        ],
      },
      {
        kind: "h2",
        text: "Tips for professional-looking exports",
      },
      {
        kind: "p",
        text: "A watermark-free export still needs to look good. Export at the same resolution as your source footage where possible \u2014 upscaling a 720p clip to 1080p will not add detail. Keep transitions subtle: a 0.5-second crossfade looks professional, while flashy effects date quickly. And if you add captions, keep them to one or two lines per screen so they stay readable on phones, where most of your audience will watch.",
      },
    ],
    faqs: [
      {
        q: "Is ClipMint really free with no watermark?",
        a: "Yes. Every export from ClipMint is watermark-free, with no account, no trial period and no paid tier that unlocks it. The site is supported by advertising.",
      },
      {
        q: "Do I need to create an account to remove the watermark?",
        a: "No. There is no account system at all \u2014 and therefore no watermark tied to being logged out. Open the editor and export.",
      },
      {
        q: "Does \u201cno watermark\u201d apply to HD exports too?",
        a: "Yes. 720p, 1080p and 4K exports are all watermark-free. The only difference between them is resolution and file size.",
      },
      {
        q: "Will my videos be uploaded to a server?",
        a: "No. All editing and rendering happens locally in your browser. Your files never leave your device.",
      },
    ],
  },
  {
    slug: "trim-merge-videos-online",
    title: "Trim & Merge Videos Online Free – How-To Guide",
    description:
      "Trim and merge videos online for free: cut unwanted parts, join clips on a timeline, smooth the joins and export MP4. No watermark, no signup.",
    keywords: [
      "trim video online",
      "merge videos online",
      "cut video online free",
      "join videos together online",
      "video trimmer online",
    ],
    h1: "How to trim and merge videos online",
    date: "2026-09-22",
    intro:
      "Trimming (cutting unwanted parts out) and merging (joining clips into one video) are the two most common video jobs in the world \u2014 and you do not need desktop software for either. This guide walks you through both, step by step, using a free online editor that runs in your browser with no watermark on the result.",
    blocks: [
      {
        kind: "h2",
        text: "What trimming and merging actually do",
      },
      {
        kind: "p",
        text: "Trimming removes footage from the start, end, or middle of a clip: the rambling intro, the shaky bit where you fumbled the phone, the ten seconds of silence at the end. Merging places two or more clips back-to-back so they play as a single video. Together they cover most real jobs: cutting a long recording down to its best moments and stitching those moments into one shareable file.",
      },
      {
        kind: "h2",
        text: "Step 1: Get your clips into the editor",
      },
      {
        kind: "p",
        text: "Open ClipMint\u2019s editor and drag your video files into the media bin. MP4, WebM and MOV files all work, and everything stays on your device \u2014 there is no upload wait, even for large files. Drag the clips onto the timeline in the order you want them to play.",
      },
      {
        kind: "h2",
        text: "Step 2: Trim each clip",
      },
      {
        kind: "p",
        text: "Select a clip on the timeline and drag its left or right edge inward to cut footage from the start or end. To remove a section from the middle, move the playhead to where the bad section starts, press S to split, move to where it ends, press S again, then delete the middle piece. Zoom the timeline in for frame-accurate cuts \u2014 this is the difference between a choppy edit and a clean one.",
      },
      {
        kind: "h2",
        text: "Step 3: Merge clips into one video",
      },
      {
        kind: "p",
        text: "Merging is simply arrangement: clips placed next to each other on the timeline export as one continuous video. Drag clips to reorder them until the sequence flows. If two clips were shot in different lighting, use the per-clip filters \u2014 a small brightness or saturation tweak on one clip can make the join invisible.",
      },
      {
        kind: "h2",
        text: "Step 4: Smooth the joins",
      },
      {
        kind: "p",
        text: "A hard cut between two clips can feel abrupt. A short crossfade transition \u2014 around half a second \u2014 blends the end of one clip into the start of the next and makes the whole video feel intentional. Use them sparingly: crossfades on every cut look amateurish, but one or two at the right moments elevate the edit.",
      },
      {
        kind: "h2",
        text: "Common mistakes to avoid",
      },
      {
        kind: "p",
        text: "The biggest beginner mistake is trimming too tightly \u2014 leave a breath of a second around speech so sentences do not feel clipped. The second is merging clips with wildly different audio levels; set per-clip volume so the viewer is not reaching for their volume control mid-video. Finally, always watch the full timeline once before exporting. It takes a minute and catches the one bad cut you would otherwise only notice after sharing.",
      },
      {
        kind: "h2",
        text: "Step 5: Export your finished video",
      },
      {
        kind: "p",
        text: "Choose 720p for quick sharing, 1080p for full HD, or 4K if your source supports it, then export. MP4 rendering happens frame-by-frame in your browser \u2014 how long it takes depends on your device and timeline \u2014 and downloads with no watermark. Keep the tab focused while it renders.",
      },
    ],
    faqs: [
      {
        q: "Can I trim a video without downloading software?",
        a: "Yes. ClipMint trims video entirely in your browser \u2014 drag the clip edges or split at the playhead, then export. Nothing to install.",
      },
      {
        q: "How many videos can I merge together?",
        a: "There is no fixed limit. Arrange as many clips as you like on the timeline; they export as one continuous MP4.",
      },
      {
        q: "Will merging reduce video quality?",
        a: "Export at 720p or 1080p to match your source footage and quality loss is minimal. Avoid repeatedly re-exporting the same file, which degrades any video.",
      },
      {
        q: "Is there a watermark on trimmed or merged videos?",
        a: "No. Exports from ClipMint never carry a watermark, regardless of how many clips you trim or merge.",
      },
    ],
  },
  {
    slug: "add-subtitles-video-online",
    title: "Add Subtitles to Video Online – Free Guide",
    description:
      "Add subtitles and captions to a video online for free: timed text, best practices for readability, and exporting MP4 with burned-in captions. No watermark.",
    keywords: [
      "add subtitles to video online",
      "add captions to video online",
      "add text to video online",
      "subtitle maker online free",
    ],
    h1: "How to add subtitles to a video online",
    date: "2026-09-22",
    intro:
      "Most social video is watched on mute \u2014 viewers scroll with the sound off and decide in seconds whether to keep watching. Subtitles and captions fix that: they make your video watchable anywhere and accessible to everyone. This guide shows you how to add clean, timed subtitles to any video in your browser, free and without a watermark.",
    blocks: [
      {
        kind: "h2",
        text: "Subtitles, captions and titles \u2014 what is the difference?",
      },
      {
        kind: "p",
        text: "The terms overlap, but it helps to separate them. Subtitles transcribe spoken dialogue, usually for translation or clarity. Captions include dialogue plus relevant non-speech information, like [music] or [applause]. Titles are standalone text: the video\u2019s name at the start, a speaker\u2019s name in a lower third, or a call to action at the end. A single video often needs all three, and the technique for adding them is the same: text, timed to appear and disappear at the right seconds.",
      },
      {
        kind: "h2",
        text: "Why subtitles boost your video\u2019s performance",
      },
      {
        kind: "p",
        text: "Subtitled videos get watched longer. On feeds where autoplay is muted, text is the hook that stops the scroll \u2014 viewers read the first line, get curious, and unmute. Subtitles also make your content accessible to deaf and hard-of-hearing viewers and to anyone watching in a noisy or quiet environment. If you publish video anywhere public, subtitles are one of the highest-return improvements you can make for the least effort.",
      },
      {
        kind: "h2",
        text: "Adding timed subtitles step by step",
      },
      {
        kind: "ol",
        items: [
          "Open ClipMint\u2019s editor and load your video onto the timeline.",
          "Scrub the playhead to the moment the first line is spoken.",
          "Add a text caption, type the line, and set its start time to the playhead position.",
          "Set the caption\u2019s duration so it disappears just as the next line begins \u2014 typically 2 to 5 seconds per line.",
          "Position the text in the lower third of the frame, where it does not cover faces or key action.",
          "Repeat for each spoken line, then preview the full video to check timing.",
          "Export at 720p or 1080p. The captions are burned into the MP4 permanently \u2014 no watermark, no extra step.",
        ],
      },
      {
        kind: "h2",
        text: "Best practices for readable subtitles",
      },
      {
        kind: "p",
        text: "Keep each caption to one or two short lines \u2014 if a sentence is long, split it across two captions rather than shrinking the text. Use a large, bold font with a dark outline or semi-transparent background so it stays readable over bright footage. Time captions to speech, not to scene changes: text should appear as the words are spoken and clear before the next line. And resist styling every line differently; consistent, calm captions look professional, while rainbow text looks like a meme.",
      },
      {
        kind: "h2",
        text: "A note on accuracy",
      },
      {
        kind: "p",
        text: "If you are transcribing speech yourself, play each section twice: once to type, once to verify against the audio. Paraphrasing is fine for captions \u2014 viewers will not compare your text to the audio word for word \u2014 but names, numbers and quotes should be exact. For longer videos, work in five-minute passes so fatigue does not introduce errors near the end.",
      },
    ],
    faqs: [
      {
        q: "Can I add subtitles to a video for free online?",
        a: "Yes. ClipMint lets you add timed text captions to any video in your browser for free, and they are burned into the exported MP4.",
      },
      {
        q: "Do the subtitles stay in the exported video?",
        a: "Yes. Captions are rendered into the video frames during export, so they appear on any player or platform with no extra files needed.",
      },
      {
        q: "Can I control the font size and position?",
        a: "Yes. Each caption\u2019s text, size, color and screen position are adjustable, and you can place different captions at different positions.",
      },
      {
        q: "Will there be a watermark on my subtitled video?",
        a: "No. ClipMint exports never include a watermark \u2014 your captions are the only text in the video.",
      },
    ],
  },
];

export function getGuide(slug: string): Guide | undefined {
  return guides.find((g) => g.slug === slug);
}
