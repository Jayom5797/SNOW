// The look of the video. The same palette as the app (design.md): a warm near-black, cream text, and the cyan and blue of the logo.
export const COLORS = {
  ink: "#151413",
  panel: "#1c1b19",
  raise: "#252321",
  line: "#ece4d433",
  text: "#efe9de",
  muted: "#b4aea3",
  flame: "#80f4ff",
  ember: "#3da5ff",
  core: "#e9fbff",
} as const;

export const FONT = '"Inter Tight", system-ui, -apple-system, "Segoe UI", sans-serif';
export const MONO = '"Roboto Mono", ui-monospace, Menlo, Consolas, monospace';

export const WIDTH = 1920;
export const HEIGHT = 1080;
export const FPS = 30;

// Colour themes. A tour picks one (`fx.accent`); the components read the colours through useColors(), so the diagram, the code, the
// captions, the shapes and the effects all follow it. "cyan" is SNOW's own. "lantern" is the amber of a lit lantern with a ghost green
// beside it; "ghost" is that green; "blood" is a deep red.
export type Accent = { flame: string; ember: string; core: string };
export const ACCENTS: Record<string, Accent> = {
  cyan: { flame: "#80f4ff", ember: "#3da5ff", core: "#e9fbff" },
  lantern: { flame: "#ffb347", ember: "#5cffb0", core: "#fff1d6" },
  ghost: { flame: "#5cffb0", ember: "#2fb9c4", core: "#e6fff4" },
  blood: { flame: "#ff6b7a", ember: "#c8102e", core: "#ffe3e6" },
};
export const ACCENT_NAMES = Object.keys(ACCENTS);

/** "#rrggbb" and an opacity from 0 to 1 -> "#rrggbbaa". */
export const alpha = (hex: string, opacity: number) => `${hex}${Math.round(Math.min(Math.max(opacity, 0), 1) * 255).toString(16).padStart(2, "0")}`;
