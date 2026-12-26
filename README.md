# ClipMint

Free online video editor that runs entirely in the visitor's browser.
Trim, split and merge clips, add text/title templates and transitions,
voiceover capture, and GIF/video export — plus two standalone tools:
extract audio from video and video thumbnail grabber.

**Live:** https://clipmint-tools.vercel.app

Built with **Next.js + TypeScript + Tailwind CSS**. Everything is
client-side: no signup, no uploads — videos never leave the device.
AdSense-ready (env-gated ad slots, `ads.txt` route); see `.env.example`.

Sister site to ToolMint, PDFMint and PixelMint.

## Run it

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build (must pass with zero TS errors)
npm test
```
