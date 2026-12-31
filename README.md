# Snow Studio

Turn prompts and uploaded resources into **editable, component-based 30s to 90s videos** powered by **Google AI Studio Free Tier** (`gemini-3.8-flash` + `gemini-3.8-flash-tts`), **266 Snow Visual Styles**, **295 Snow Production Skills**, **250 attributed Prompt Motion video references**, and **AWS Amplify Gen 3**.

---

## Features

- **Landing Page (`/`)** — Product overview with live Public Gallery showcase and direct entry into the public **Sample Editor**.
- **Create Studio (`/studio`, login required)** — Enter a prompt, upload resources (images, PDFs, Markdown, code, JSON), pick duration (`30s`–`90s`), aspect ratio (`16:9` / `9:16`), video type, and Snow visual theme (or leave on **Auto** for Gemini to decide).
- **Snow Studio Component Editor (`/snow-studio`, public sample visible to all)** — Remotion Studio–inspired 4-pane editor:
  - **Preview / Edit modes**: click to play in `Preview`, click or **drag components directly on the canvas** in `Edit`.
  - **Individual Visual Layers (`.tsx`)**: `PirateShip.tsx`, `Moon.tsx`, `Lighthouse.tsx`, `OceanWaves.tsx`, `CompassRose.tsx`, `Stars.tsx`, `TitleText.tsx`, `Captions.tsx`, `Background.tsx`.
  - **Live selection bounding boxes**, **style lock/unlock**, **right-click context menu**, **Apply Timing / Layout to All Scenes**, **live `PirateShip.tsx` / `Overlay.tsx` code overrides**, **standalone Remotion `.tsx` export**, and **AI Edit** powered by Gemini.
- **Public Gallery (`/gallery`)** — Community showcase of public creator videos with search, theme filters, views, and likes.
- **Personal Gallery / Dashboard (`/dashboard`, login required)** — Manage private/public videos, stats, edit, watch, export, and delete.
- **YouTube-Style Watch & Export Page (`/export/[id]`)** — Theater player, clickable chapters, likes, share link, Public/Private toggle, persistent comments, Up Next sidebar, and MP4 download.
- **Skills & Video Reference Library (`/library`)** — Searchable catalog of **266 Snow visual styles**, **295 Snow production skills**, and **250 attributed [prompt-motion.com](https://prompt-motion.com) video references** (streamed from source CDN with creator credit; no third-party MP4s are redistributed in this repo).

---

## Free Tier Gemini Models

| Stage | Model | Tier |
| --- | --- | --- |
| Storyboard Director & AI Code Edit | `gemini-3.8-flash` | Google AI Studio **Free Tier** |
| Narration Voiceover (TTS) | `gemini-3.8-flash-tts` | Google AI Studio **Free Tier** |
| Optional Native Video Clips | `gemini-omni-1.2-flash` | Optional Paid Tier |
| Local Export | **FFmpeg 9.1** (or browser WebM fallback on serverless) | Local / Browser (**\$0**) |

---

## Local Development

```bash
npm install
cp .env.example .env.local
# Paste your Google AI Studio API key into GEMINI_API_KEY= in .env.local
npm run dev
```

Open **http://localhost:3000**.

### Demo Accounts (Auto-Seeded)
| Name | Email | Password |
| --- | --- | --- |
| Maya Lin | `maya@snowstudio.dev` | `snow1234` |
| Kai Drake | `kai@snowstudio.dev` | `pirate123` |
| Alex Mercer | `alex@snowstudio.dev` | `demo1234` |

---

## Deploy on AWS Amplify Gen 3

1. Authenticate AWS CLI (`aws login --profile snow` or your SSO profile).
2. Create the Amplify Gen 3 app:
   ```bash
   aws amplifygen3 create --name snow-studio --profile snow
   ```
3. Store your Gemini API key securely as a server-side secret:
   ```bash
   aws amplifygen3 var set GEMINI_API_KEY --secret --profile snow
   ```
4. Deploy preview:
   ```bash
   aws amplifygen3 deploy --profile snow
   ```
5. After verifying preview, deploy production:
   ```bash
   aws amplifygen3 deploy -e production --profile snow
   ```

> Built for the **AWS Builder Center "Amplify Your Ideas" Hackathon** using the AWS Amplify Gen 3 agent skill.
