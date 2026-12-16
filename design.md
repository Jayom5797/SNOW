# SNOW design direction

This file is the direction that the antislop filter (`antislop` skill, `anti-slop` repository) needs. It records what the product already looks like, measured from `frontend/src/styles/`, and the rules for new screens. It does not copy another product. The Descript dashboard layout is a layout reference only (a home with one next step, a continue row, project cards); colors, type and wording are SNOW's own.

Dial: ENERGY 2 / RHYTHM 2 / MOTION 1

Reading this as: a creator tool for developers who explain their own code, in a dark "night above the clouds" style with a cyan and blue accent, quiet and tool-like. The home page can be bolder than the working screens. The studio is calm so the diagram and the code are the focal point.

## Identity

- **Name and mark:** SNOW, a cyan half dome with a speckled edge over a line (the logo in `frontend/public/brand`, sources in `brand/`). The dome is the one repeated motif: the flame accent is the logo's cyan, and it is used for the one thing to do next on a screen.
- **Voice:** plain and specific. Say what the button does ("Publish version 2", "Record scene 3"), never "Get started". No em dashes. No numbers or claims we cannot show from our own runs.
- **Honesty rule:** every figure on screen comes from the user's own data or is not shown. Empty states say what is missing and what to do.

## Color (measured)

| Token | Value | Use |
|---|---|---|
| `--color-ink` | `#151413` | page background |
| `--color-panel` | `#1c1b19` | cards, panels |
| `--color-raise` | `#252321` | raised or hovered surface |
| `--color-line` | `#ece4d414` | hairline borders |
| `--color-text` | `#efe9de` | body text (cream) |
| `--color-muted` | cream at 56% | secondary text, kept at 4.5:1 or better on ink and panel |
| `--color-flame` | `#80f4ff` | the one next action, current step, focus ring |
| `--color-ember` | `#3da5ff` | small marks only (sun, active dot) |
| `--color-core` | `#e9fbff` | primary button fill (ice white) |

Studio surfaces use `--st-bg #0c0c0b`, `--st-panel #141413`, `--st-panel-2 #1b1a18`, `--st-line #2b2926`, `--st-muted #8d887e`, `--st-text-2 #b4aea3`.

Palette cap: warm-cream neutrals plus one accent (flame, a cyan, with ember, a stronger blue, for tiny marks). No orange, yellow, purple or green accents. Orange and yellow remain only where they carry meaning or are the user's own choice: the pen colours, the camera lighting presets, and the 404 aquarium. Status uses words and shape first, color second. Reason: one accent keeps the next action findable on a dark screen.

## Type

- **Face:** Inter Tight (`/fonts/inter_tight-s.p.2q0khlq77_eaw.woff2`, declared in `app.css`). Reason: tight, compact, readable at 12 to 14 px, which the studio needs. It is a deliberate choice for density, not a default.
- **Scale:** page title 40 to 48 px with tight tracking, section title 18 to 20 px, body 14 to 16 px, studio controls 12 to 13 px, mono only for code and commands.
- No uppercase labels with wide tracking. No large monospace headings.

## Shape and depth

- Radius: cards 12 px, buttons and inputs 8 px, chips 6 px. Pills only for status chips that are real states. Not everything is round.
- Borders are hairlines, not shadows. A shadow is used only to lift a floating window (the code inspector, menus) above the page.
- No glassmorphism, no glow, no gradients on surfaces. The one gradient allowed is the ice-white tint on the primary button, because it matches the logo dome.
- No background grid except the diagram canvas, where the dot grid is a drawing aid.

## Layout rules

- One focal point per screen: the next step. Everything else defers to it.
- Sections differ from each other (a checklist, a row of cards, a table of repositories), they are not the same card grid repeated.
- Cards are not identical on purpose: the "continue" card is wider and shows a picture; repository and tour cards show real status.
- Account pages: left menu, content max about 880 px. The studio uses the full window.
- Whitespace separates groups; do not add dividers on top of it.

## Interaction rules

- Every control works and has a loading, empty and error state.
- Keyboard: every action reachable with Tab, Enter, Space, Escape; visible focus ring in flame, never removed.
- Touch targets are at least 44 px high on phones. No horizontal scrolling at 360 px.
- Motion: hover and focus states, a 150 ms fade for panels. No entrance animations on scroll. Reduced motion is respected.
- Icons: only where they carry meaning; text labels stay next to them. No sparkle, star, lightning or robot icons.

## Do not

- Fake statistics, testimonials, "trusted by" bars, "most popular" badges, generic FAQs.
- Eyebrow pills above headings, arrows on every button, three identical feature cards.
- "AI-powered", "seamless", "effortless", "revolutionary" or similar words. The AI helpers are named by what they do ("Plan the video", "Suggest highlights from what you said").

## Checks before a screen ships

Run the antislop Delivery Gate, then: contrast of every text pair, keyboard pass, 360 px pass, empty and error state seen at least once, and a real click on every control.
