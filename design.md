# Snow Studio Design System

> Reading this as: Creative motion-video studio for builders, educators, and founders turning prompts and resources into directed 30s to 90s videos, in an editorial film-room style, dial **ENERGY 2 / RHYTHM 2 / MOTION 2**.

## Identity
- **Wordmark**: `Snow Studio`
- **Logo font slot**: `Sogea` via local `@font-face` (`public/fonts/Sogea.woff2`), falling back gracefully to `Space Grotesk` (geometric sans) until the licensed font file is added.
- **Body font**: `Plus Jakarta Sans` for crisp UI readability across light and dark modes.
- **Mono font**: `JetBrains Mono` reserved strictly for numeric timecodes (`00:15 / 01:00`), frame counters, and code snippet previews.
- **Identity motif**: Film-gate frame tick marks and timecode markers carried across the duration slider, editorial SVG storyboard timeline, and video player scrubber.

## Color System (3 core tones + 1 deliberate accent)
| Token | Dark Mode (Film Room) | Light Mode (Studio Paper) | Purpose |
| --- | --- | --- | --- |
| `--bg` | `#0D1116` | `#F5F3EE` | Primary canvas backdrop |
| `--surface` | `#151B23` | `#FFFFFF` | Cards, panels, inspector |
| `--surface-muted` | `#1C242F` | `#EAE6DE` | Nested inputs, subtle chips |
| `--border` | `#2A3441` | `#D6D0C4` | Hairline structural dividers |
| `--fg` | `#EEF3F7` | `#14191F` | Primary readable text (>12:1 contrast) |
| `--fg-muted` | `#9CAAB8` | `#525E6B` | Secondary labels (>5:1 contrast) |
| `--accent` | `#39B5BE` | `#156C75` | Primary action, active focus, active timecode |
| `--accent-soft` | `rgba(57,181,190,0.14)` | `rgba(21,108,117,0.12)` | Active tab and selected scene highlight |
| `--danger` | `#E06C65` | `#B23A35` | Verified errors and failed renders |
| `--ok` | `#59B58A` | `#1F7A52` | Completed exports and free-tier status |

## Gradients & Orbs (Purpose-Gated)
- **FeralUI-inspired muted gradients**: Used selectively inside the focal video preview stage and theme swatch cards (Japanese-inspired slate, indigo, moss, persimmon, and mist tones). Never spread as a loud page-wide neon wash.
- **Thinking Orbs (`libraries.dev/orbs` style)**: Animated Canvas orb reflects live pipeline states (`idle`, `analyzing`, `planning`, `voicing`, `rendering`, `muxing`, `done`, `error`).

## Interactive Craft (MicroKit + BagUI style)
- Self-contained React + Tailwind controls with tactile focus rings, keyboard navigation (`Tab`, `Enter`, `Space`, `Escape`), and 44px minimum touch targets on mobile.
- Clean two-column studio layout on desktop (`composer` + `stage`), stacked cleanly on mobile with zero horizontal overflow.
- Every data view includes **empty**, **loading**, and **error/retry** states.

## Copywriting & Honesty Rules
- Specific, plain language (no hype buzzwords, no em dashes in UI copy).
- Zero fabricated stats or testimonials.
- Transparent Free Tier indicator (`gemini-3.8-flash` + `gemini-3.8-flash-tts` + local `FFmpeg 9.1` MP4 renderer) and honest cost estimate for the optional Paid Tier (`gemini-omni-1.2-flash`).
