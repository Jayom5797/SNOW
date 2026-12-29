import React from "react";
import { alpha } from "./theme";
import { useFonts, useStyleTokens } from "./palette";
import type { Palette, StyleTokens } from "./palette";
import type { Layer } from "./types";

// The designed blocks of a scene: a result card with bars, numbered step cards, and a row of big figures. Plain JSON in (the layer),
// a picture out; every move is a function of `ms`, the time since the layer began, so a still of any frame is exact.
// Sizes are in cqw (a share of the stage's width), so the blocks scale with the video like the text layers do.

const clamp = (value: number, low = 0, high = 1) => Math.min(Math.max(value, low), high);
/** 0 before `from`, 1 after `from + duration`, eased out in between. */
export const progress = (ms: number, from: number, duration: number) => 1 - Math.pow(1 - clamp((ms - from) / duration), 3);

/**
 * "96.75%" counts up from 0 as `p` goes from 0 to 1, keeping its decimals and what surrounds the number. At p = 1 it is the original
 * text, character for character, so a still of the end of the move shows exactly what the plan said.
 */
export function countUp(text: string, p: number): string {
  if (p >= 1) return text;
  const match = /^(\D*)(\d+(?:\.\d+)?)(.*)$/.exec(text);
  if (!match) return text;
  const decimals = match[2].includes(".") ? match[2].split(".")[1].length : 0;
  return `${match[1]}${(Number(match[2]) * p).toFixed(decimals)}${match[3]}`;
}

/**
 * The largest font size (in cqw) at which `text` fits `room` cqw wide, never above `max`. A bold figure is about 0.62 of its font size
 * wide per character, so the size is worked out from what is written, not fixed: a four figure row and a one figure card both fit.
 */
export function fitSize(text: string, room: number, max: number, min = 1.6): number {
  const size = room / (Math.max(text.length, 1) * 0.62);
  return Math.round(Math.min(max, Math.max(min, size)) * 100) / 100;
}

type Common = { layer: Layer; ms: number; c: Palette };

const panel = (c: Palette, tokens: StyleTokens): React.CSSProperties => {
  // The product's own dark card, or this style's card: its corner, outline and shadow.
  if (tokens.frame === "hud") {
    return {
      background: `linear-gradient(160deg, ${alpha(c.raise, 0.92)}, ${alpha(c.ink, 0.9)})`,
      border: `1px solid ${alpha(c.flame, 0.26)}`,
      borderRadius: "0.8cqw",
      boxShadow: `0 1.6cqw 4cqw #000a, 0 0 3cqw ${alpha(c.flame, 0.08)}, inset 0 0 0 1px #ffffff0d`,
    };
  }
  const edge = Math.max(tokens.shape.border, 1) * 2;
  const shadow = tokens.shape.shadow === "glow" ? `0 0 3cqw ${alpha(c.flame, 0.2)}` : tokens.shape.shadow === "soft" ? `0 1cqw 3cqw ${alpha(c.text, 0.14)}` : tokens.shape.shadow === "hard" ? `${edge / 19.2}cqw ${edge / 19.2}cqw 0 ${c.text}` : "none";
  return { background: c.panel, border: `${tokens.shape.border}px solid ${c.line}`, borderRadius: `${(tokens.shape.radius / 19.2).toFixed(2)}cqw`, boxShadow: shadow };
};

/** A result card: a heading and a badge, then rows with a figure and a bar that fills. */
export const ResultCard: React.FC<Common> = ({ layer, ms, c }) => {
  const f = useFonts();
  const tokens = useStyleTokens();
  const rows = layer.rows ?? [];
  const head = progress(ms, 0, 450);
  return (
    <div style={{ ...panel(c, tokens), padding: "2cqw 2.2cqw", fontFamily: f.body, color: c.text, boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "1.2cqw", opacity: head, transform: `translateY(${(1 - head) * 0.8}cqw)` }}>
        <div style={{ minWidth: 0, overflowWrap: "anywhere", fontSize: `${fitSize(layer.heading ?? "", Math.max((layer.w ?? 5000) / 100 - 4.4 - (layer.badge ? layer.badge.length * 0.9 + 3 : 0), 8), 3.8, 2.2)}cqw`, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.05 }}>{layer.heading}</div>
        {layer.badge ? (
          <div style={{ fontFamily: f.mono, fontSize: "1cqw", letterSpacing: "0.14em", textTransform: "uppercase", color: c.flame, border: `1px solid ${alpha(c.flame, 0.5)}`, borderRadius: 99, padding: "0.4cqw 1.1cqw", whiteSpace: "nowrap", background: alpha(c.flame, 0.08) }}>{layer.badge}</div>
        ) : null}
      </div>
      <div style={{ marginTop: "1.8cqw", display: "grid", gap: rows.length === 1 ? "1cqw" : "1.3cqw" }}>
        {rows.map((row, i) => {
          const start = 350 + i * 150;
          const appear = progress(ms, start, 350);
          const fill = progress(ms, start + 120, 950);
          const big = rows.length === 1;
          return (
            <div key={i} style={{ opacity: appear, transform: `translateX(${(1 - appear) * -1.2}cqw)` }}>
              {big ? (
                <>
                  <div style={{ fontFamily: f.mono, fontSize: "1.15cqw", letterSpacing: "0.12em", textTransform: "uppercase", color: c.muted }}>{row.label}</div>
                  <div style={{ margin: "0.3cqw 0 0.9cqw", fontSize: `${fitSize(row.text, Math.max((layer.w ?? 5000) / 100 - 4.4, 8), 7)}cqw`, whiteSpace: "nowrap", fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1, color: c.flame, textShadow: `0 0 2.6cqw ${alpha(c.flame, 0.45)}`, fontVariantNumeric: "tabular-nums" }}>{countUp(row.text, fill)}</div>
                </>
              ) : (
                <div style={{ display: "flex", justifyContent: "space-between", fontFamily: f.mono, fontSize: "1.3cqw", letterSpacing: "0.02em", marginBottom: "0.5cqw" }}>
                  <span style={{ color: c.muted, minWidth: 0, overflowWrap: "anywhere" }}>{row.label}</span>
                  <span style={{ color: c.flame, whiteSpace: "nowrap", paddingLeft: "1cqw" }}>{countUp(row.text, fill)}</span>
                </div>
              )}
              <div style={{ height: big ? "0.9cqw" : "0.75cqw", borderRadius: 99, background: alpha(c.text, 0.09), overflow: "hidden" }}>
                <div style={{ width: `${clamp(row.value, 0, 100) * fill}%`, height: "100%", borderRadius: 99, background: `linear-gradient(90deg, ${alpha(c.ember, 0.9)}, ${c.flame})`, boxShadow: `0 0 1.2cqw ${alpha(c.flame, 0.55)}` }} />
              </div>
            </div>
          );
        })}
      </div>
      {layer.note ? <div style={{ marginTop: "1.8cqw", fontSize: "1.45cqw", lineHeight: 1.35, color: c.muted, opacity: progress(ms, 350 + rows.length * 150 + 300, 500) }}>{layer.note}</div> : null}
    </div>
  );
};

/** Numbered step cards in a grid. Each card slides in, then its edge lights once. */
export const StepCards: React.FC<Common> = ({ layer, ms, c }) => {
  const f = useFonts();
  const tokens = useStyleTokens();
  const items = layer.items ?? [];
  const columns = Math.min(Math.max(layer.columns ?? Math.min(items.length, 4), 2), 4);
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: "1.1cqw", fontFamily: f.body, color: c.text }}>
      {items.map((item, i) => {
        const start = i * 170;
        const appear = progress(ms, start, 450);
        const pulse = 1 - progress(ms, start + 350, 700);
        return (
          <div key={i} style={{ ...panel(c, tokens), padding: "1.4cqw 1.5cqw", minHeight: "9cqw", boxSizing: "border-box", opacity: appear, transform: `translateY(${(1 - appear) * 1.8}cqw)`, borderColor: alpha(c.flame, 0.26 + pulse * 0.6), boxShadow: `0 1.6cqw 4cqw #000a, 0 0 ${1 + pulse * 3}cqw ${alpha(c.flame, 0.1 + pulse * 0.35)}, inset 0 0 0 1px #ffffff0d` }}>
            <div style={{ fontFamily: f.mono, fontSize: "0.95cqw", letterSpacing: "0.18em", color: c.flame, opacity: 0.85 }}>STEP {String(i + 1).padStart(2, "0")}</div>
            <div style={{ marginTop: "0.5cqw", fontSize: "1.9cqw", fontWeight: 650, lineHeight: 1.15, overflowWrap: "anywhere" }}>{item.label}</div>
            {item.detail ? <div style={{ marginTop: "0.45cqw", fontSize: "1.3cqw", lineHeight: 1.3, color: c.muted, overflowWrap: "anywhere" }}>{item.detail}</div> : null}
          </div>
        );
      })}
    </div>
  );
};

/** A row of big figures that count up, each with a label under it. */
export const StatsRow: React.FC<Common> = ({ layer, ms, c }) => {
  const f = useFonts();
  const tokens = useStyleTokens();
  const items = layer.items ?? [];
  // Every figure in the row gets the same size, the largest at which the longest of them fits its box (the row is `w` cqw wide, with a
  // gap between boxes and padding inside them), so the numbers line up and none of them runs out of its box.
  const gap = 2.2;
  const inner = Math.max(((layer.w ?? 8800) / 100 - gap * (items.length - 1)) / Math.max(items.length, 1) - 2.8, 4);
  const size = Math.min(...items.map((item) => fitSize(item.value ?? "", inner, 6)), 6);
  return (
    <div style={{ display: "flex", justifyContent: "center", gap: "2.2cqw", fontFamily: f.body }}>
      {items.map((item, i) => {
        const start = i * 200;
        const appear = progress(ms, start, 450);
        const count = progress(ms, start + 100, 1100);
        return (
          <div key={i} style={{ ...panel(c, tokens), flex: "1 1 0", minWidth: 0, padding: "1.6cqw 1.4cqw", textAlign: "center", boxSizing: "border-box", opacity: appear, transform: `translateY(${(1 - appear) * 1.8}cqw)` }}>
            <div style={{ fontSize: `${size}cqw`, whiteSpace: "nowrap", fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1, color: c.flame, textShadow: `0 0 2.4cqw ${alpha(c.flame, 0.45)}`, fontVariantNumeric: "tabular-nums" }}>{countUp(item.value ?? "", count)}</div>
            <div style={{ marginTop: "0.7cqw", fontFamily: f.mono, fontSize: "1.2cqw", letterSpacing: "0.12em", textTransform: "uppercase", color: c.muted, overflowWrap: "anywhere" }}>{item.label}</div>
          </div>
        );
      })}
    </div>
  );
};

/**
 * A soft hot spot over a picture: where a model might be looking. It is an illustration, not the output of a real run, so a small tag
 * says so. `heat` is the spot (percent of the picture), `ms` the time since the picture's layer began.
 */
export const HeatOverlay: React.FC<{ heat: NonNullable<Layer["heat"]>; ms: number }> = ({ heat, ms }) => {
  const f = useFonts();
  const tokens = useStyleTokens();
  const p = progress(ms, heat.at_ms ?? 900, 1100);
  const size = heat.r * 2;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: `${heat.x}%`,
          top: `${heat.y}%`,
          width: `${size}%`,
          aspectRatio: "1",
          transform: `translate(-50%, -50%) scale(${0.55 + 0.45 * p})`,
          borderRadius: "50%",
          opacity: p * 0.92,
          background: "radial-gradient(circle, rgba(255,70,40,0.85) 0%, rgba(255,160,30,0.7) 28%, rgba(240,235,60,0.45) 48%, rgba(60,220,170,0.22) 72%, rgba(60,200,255,0) 100%)",
          mixBlendMode: "screen",
          pointerEvents: "none",
        }}
      />
      <div style={{ position: "absolute", left: "3%", bottom: "3%", fontFamily: f.mono, fontSize: "0.9cqw", letterSpacing: "0.14em", textTransform: "uppercase", color: "#efe9de", background: "#000000b8", border: "1px solid #ffffff2e", borderRadius: 99, padding: "0.25cqw 0.7cqw", opacity: p }}>Illustrative overlay</div>
    </>
  );
};
