import React, { createContext, useContext } from "react";
import { STYLES } from "../../shared/styles.js";
import { ACCENTS, COLORS } from "./theme";
import type { Accent } from "./theme";
// The look in force: the colours, type, backdrop, frame, shape and motion of the video's style, and the accent the tour chose (which, when it
// is set, replaces the style's own accent colours so an old tour keeps the look it had). Every component reads colours through useColors()
// and the rest through useStyleTokens(), so a style reaches the diagram, the cards, the code, the captions, the kit and designed scenes alike.
export type Palette = Record<keyof typeof COLORS, string> & Accent & { good: string; warn: string };
export type StyleTokens = {
  mode: "dark" | "light";
  palette: Record<string, string>;
  backdrop: { kind: string; a: string; b: string };
  frame: string;
  fonts: { display: string; body: string; mono: string; figure: string };
  type: { weight: number; tracking: number; upper: boolean; scale: number };
  shape: { radius: number; border: number; shadow: string };
  motion: { enter: string; ease: string; distance: number; speed: number; stagger: number };
  density: string;
};
const DEFAULT_TOKENS = STYLES.cinematic.tokens as StyleTokens;
type Value = { palette: Palette; tokens: StyleTokens };
const build = (tokens: StyleTokens, accent?: string): Value => {
  const palette = { ...tokens.palette } as unknown as Palette;
  const chosen = accent ? ACCENTS[accent] : undefined;
  if (chosen) Object.assign(palette, chosen);
  return { palette, tokens };
};
const Context = createContext<Value>(build(DEFAULT_TOKENS));
/**
 * Sets the style (`style`: its tokens, from a resolved style) and the tour's accent. With neither given it passes on what is already in force,
 * so a piece that wraps itself in a provider (the kit's Screen) no longer resets the colours the tour chose.
 */
export const PaletteProvider: React.FC<{ accent?: string; style?: StyleTokens | null; children: React.ReactNode }> = ({ accent, style, children }) => {
  const parent = useContext(Context);
  if (accent === undefined && !style) return <>{children}</>;
  return <Context.Provider value={build(style ?? parent.tokens, accent)}>{children}</Context.Provider>;
};
export const useColors = () => useContext(Context).palette;
export const useStyleTokens = () => useContext(Context).tokens;
/** A CSS font-family list for one of the families the video carries, with fallbacks. */
export const fontStack = (family: string, mono = false): string => `"${family}", ${mono ? 'ui-monospace, Menlo, Consolas, monospace' : family === "Fraunces" || family === "Cinzel" ? "Georgia, serif" : 'system-ui, -apple-system, "Segoe UI", sans-serif'}`;
/** The three type families of the style as CSS font-family lists. */
export const useFonts = () => {
  const { fonts } = useStyleTokens();
  return { display: fontStack(fonts.display), body: fontStack(fonts.body), mono: fontStack(fonts.mono, true) };
};
