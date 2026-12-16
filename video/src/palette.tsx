import React, { createContext, useContext } from "react";
import { ACCENTS, COLORS } from "./theme";
import type { Accent } from "./theme";

// The palette in force: the fixed colours (ink, text, muted) plus the accent the tour chose.
export type Palette = Record<keyof typeof COLORS, string> & Accent;
const build = (accent: Accent): Palette => ({ ...COLORS, ...accent });
const PaletteContext = createContext<Palette>(build(ACCENTS.cyan));

export const PaletteProvider: React.FC<{ accent?: string; children: React.ReactNode }> = ({ accent, children }) => (
  <PaletteContext.Provider value={build(ACCENTS[accent ?? "cyan"] ?? ACCENTS.cyan)}>{children}</PaletteContext.Provider>
);
export const useColors = () => useContext(PaletteContext);
