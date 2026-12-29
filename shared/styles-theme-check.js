// Test helper: Cinematic Tech must equal the colours of video/src/theme.ts, which is the look every tour had before styles existed. The theme
// file is TypeScript, so its values are read from its text (a regular expression over `name: "#rrggbb"` lines) and compared with the style.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { STYLES } from "./styles.js";
export function CINEMATIC_PALETTE_MATCHES_THEME() {
  const text = readFileSync(fileURLToPath(new URL("../video/src/theme.ts", import.meta.url)), "utf8");
  const block = text.slice(text.indexOf("export const COLORS"), text.indexOf("} as const"));
  const problems = [];
  for (const key of ["ink", "panel", "raise", "line", "text", "muted", "flame", "ember", "core"]) {
    const found = new RegExp(`\\b${key}: "(#[0-9a-fA-F]{6,8})"`).exec(block)?.[1];
    if (!found) problems.push(`${key} not found in theme.ts`);
    else if (found.toLowerCase() !== STYLES.cinematic.tokens.palette[key].toLowerCase()) problems.push(`${key}: theme ${found}, style ${STYLES.cinematic.tokens.palette[key]}`);
  }
  return problems;
}
