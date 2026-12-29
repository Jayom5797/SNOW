import React, { useMemo } from "react";
import { interpolate, Easing } from "remotion";
import { alpha } from "./theme";
import { useEditing } from "./editing";
import { useColors, useFonts } from "./palette";
import { CODE_COLORS, tokenizeLines } from "./tokenize";
import type { CodeStepData, CodeToken } from "./types";

// Real lines of code, one step after another. A step is a window of a file with some lines in focus. Between two steps the lines
// that are in both slide to their new place, lines that leave fade out, lines that arrive fade in, and the focus moves.
// Every position is a function of time, so a frame is the same in the Player and in the render. Roboto Mono is monospaced, so
// where a line sits needs no measuring.

const ADVANCE = 0.6; // Roboto Mono: each character is 0.6 of the font size wide.
const LINE_HEIGHT = 1.55;
const DIM = 0.34;
export const STEP_MOVE_MS = 520;

type Line = { key: string; no: number; tokens: CodeToken[]; row: number; focused: boolean };
type Layout = { lines: Line[]; scroll: number };

const stepTokens = (step: CodeStepData) => step.tokens ?? tokenizeLines(step.text, step.language);

/** Which lines a step shows, where they sit, and how far the window is scrolled so the focus is near the middle. */
function layoutStep(step: CodeStepData, rowsOnScreen: number): Layout {
  const tokens = stepTokens(step);
  const lines: Line[] = tokens.map((t, i) => {
    const no = step.start_line + i;
    return { key: `${step.path}:${no}`, no, tokens: t, row: i, focused: no >= step.focus_from && no <= step.focus_to };
  });
  const focusRows = lines.filter((l) => l.focused).map((l) => l.row);
  const first = focusRows.length ? Math.min(...focusRows) : 0;
  const last = focusRows.length ? Math.max(...focusRows) : 0;
  const middle = (first + last + 1) / 2;
  const maxScroll = Math.max(0, lines.length - rowsOnScreen);
  const scroll = Math.min(Math.max(middle - rowsOnScreen / 2, 0), maxScroll);
  return { lines, scroll };
}

/** The font size so that the longest line of any step fits across the width, and the lines fit in the height. */
export function fitFont(steps: CodeStepData[], width: number, height: number): number {
  const longest = Math.max(20, ...steps.flatMap((s) => s.text.split("\n").map((l) => l.replace(/\t/g, "    ").length)));
  const gutter = 5; // characters
  const bySize = (width - 64) / ((longest + gutter) * ADVANCE);
  const rows = Math.min(Math.max(...steps.map((s) => s.text.split("\n").length)), 22);
  const byHeight = (height - 24) / (rows * LINE_HEIGHT);
  return Math.floor(Math.min(34, Math.max(15, Math.min(bySize, byHeight))));
}

/** Where in the scene each step starts, in ms. Steps share the scene's time evenly; the first has a short lead-in. */
export function stepStarts(count: number, durationMs: number): number[] {
  return Array.from({ length: count }, (_, i) => Math.round((i * durationMs) / count));
}

// `margin` keeps the window clear of the monitor frame (the HUD) when there is one: pixels on each side, at this size.
type Props = { steps: CodeStepData[]; ms: number; durationMs: number; width: number; height: number; margin?: number };

export const CodeView: React.FC<Props> = ({ steps, ms, durationMs, width: fullWidth, height: fullHeight, margin = 0 }) => {
  const c = useColors();
  const f = useFonts();
  const settled = useEditing()?.settled ?? false;
  const width = fullWidth - 2 * margin;
  const height = fullHeight - 2 * margin;
  const size = useMemo(() => fitFont(steps, width, height - 72), [steps, width, height]);
  const rowH = size * LINE_HEIGHT;
  const bodyH = height - 72;
  const rowsOnScreen = Math.max(1, Math.floor(bodyH / rowH));
  const layouts = useMemo(() => steps.map((s) => layoutStep(s, rowsOnScreen)), [steps, rowsOnScreen]);
  if (steps.length === 0) return null;

  const starts = stepStarts(steps.length, durationMs);
  let index = 0;
  for (let i = 0; i < steps.length; i += 1) if (ms >= starts[i]) index = i;
  const moving = index > 0 ? Math.min(Math.max((ms - starts[index]) / STEP_MOVE_MS, 0), 1) : 1;
  const t = Easing.inOut(Easing.cubic)(moving);
  const from = index > 0 && moving < 1 ? layouts[index - 1] : null;
  const to = layouts[index];
  const step = steps[index];

  // Union of the lines of the two steps, keyed by file and line number: a line in both moves, one in only one fades.
  const keys = new Map<string, { a?: Line; b?: Line }>();
  if (from) for (const l of from.lines) keys.set(l.key, { a: l });
  for (const l of to.lines) keys.set(l.key, { ...(keys.get(l.key) ?? {}), b: l });
  const gutterW = 5 * size * ADVANCE;
  const dim = (line: Line | undefined) => (line ? (line.focused ? 1 : DIM) : 0);

  const focusRows = to.lines.filter((l) => l.focused);
  const fromFocus = from ? from.lines.filter((l) => l.focused) : [];
  const rowOf = (l: Line, layout: Layout) => l.row - layout.scroll;
  const barTop = (arr: Line[], layout: Layout) => (arr.length ? rowOf(arr[0], layout) : 0);
  const barH = (arr: Line[]) => arr.length;
  const top = from && fromFocus.length && focusRows.length ? interpolate(t, [0, 1], [barTop(fromFocus, from), barTop(focusRows, to)]) : barTop(focusRows, to);
  const rows = from && fromFocus.length && focusRows.length ? interpolate(t, [0, 1], [barH(fromFocus), barH(focusRows)]) : barH(focusRows);

  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: width - 48, height: height - 48, background: "#0d1117", borderRadius: 14, border: "1px solid #ffffff22", boxShadow: "0 24px 60px #0008", overflow: "hidden", position: "relative" }}>
        <div style={{ height: 48, display: "flex", alignItems: "center", gap: 10, padding: "0 18px", background: "#161b22", borderBottom: "1px solid #ffffff1a" }}>
          <span style={{ width: 11, height: 11, borderRadius: 99, background: "#ff5f57" }} />
          <span style={{ width: 11, height: 11, borderRadius: 99, background: "#febc2e" }} />
          <span style={{ width: 11, height: 11, borderRadius: 99, background: "#28c840" }} />
          <span style={{ marginLeft: 14, fontFamily: f.mono, fontSize: 15, color: CODE_COLORS.comment }}>{step.path}</span>
          {step.label ? <span style={{ marginLeft: "auto", fontFamily: f.mono, fontSize: 14, color: c.flame }}>{step.label}</span> : null}
        </div>
        <div style={{ position: "absolute", top: 48, left: 0, right: 0, bottom: 0, overflow: "hidden", fontFamily: f.mono, fontSize: size, lineHeight: `${rowH}px` }}>
          {focusRows.length ? (
            <div style={{ position: "absolute", left: 0, right: 0, top: 12 + top * rowH, height: rows * rowH, background: alpha(c.flame, 0.08), borderLeft: `3px solid ${c.flame}` }} />
          ) : null}
          {[...keys.values()].map(({ a, b }) => {
            const line = (b ?? a) as Line;
            const y = a && b ? interpolate(t, [0, 1], [rowOf(a, from as Layout), rowOf(b, to)]) : rowOf(line, b ? to : (from as Layout));
            const opacity = a && b ? interpolate(t, [0, 1], [dim(a), dim(b)]) : b ? interpolate(t, [0, 1], [0, dim(b)]) : interpolate(t, [0, 1], [dim(a), 0]);
            // The first step types itself in: each line slides and fades in a moment after the one above.
            const arrive = index === 0 && !from && !settled ? Math.min(Math.max((ms - ((b ?? a)?.row ?? 0) * 35) / 380, 0), 1) : 1;
            if (opacity * arrive <= 0.001 || y < -2 || y > rowsOnScreen + 1) return null;
            return (
              <div key={line.key} style={{ position: "absolute", left: 0, top: 12 + y * rowH, height: rowH, whiteSpace: "pre", opacity: opacity * arrive, transform: arrive < 1 ? `translateX(${(1 - arrive) * 22}px)` : undefined }}>
                <span style={{ display: "inline-block", width: gutterW, paddingRight: size * ADVANCE, textAlign: "right", color: line.focused ? c.flame : "#6e7681" }}>{line.no}</span>
                {line.tokens.map((token, i) => (
                  <span key={i} style={{ color: token.color ?? CODE_COLORS.text, fontStyle: token.italic ? "italic" : undefined, fontWeight: token.bold ? 700 : 400 }}>
                    {token.content.replace(/\t/g, "    ")}
                  </span>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
