import React from "react";
import { AbsoluteFill, Img } from "remotion";
import { alpha } from "./theme";
import { HeatOverlay, ResultCard, StatsRow, StepCards } from "./Cards";
import { useAspect } from "./useAspect";
import { useEditing } from "./editing";
import { useColors, useFonts, useStyleTokens } from "./palette";
import type { Palette, StyleTokens } from "./palette";
import type { Layer } from "./types";
import { SHAPE_STYLE, driftStyle, isBehind, layerMotion, layerVisible, motionStyle, revealedText } from "./viewer";

// The pictures, text and shapes a creator lays over a scene. Same rules as the viewer's StageLayers (frontend/src/components/studio):
// positions are tenths of a percent of the stage, text sizes are a share of the stage's width, motion is a function of time.
const TEXT_SIZE: Record<string, string> = { small: "2.2cqw", medium: "3.2cqw", large: "5cqw" };
const fillsFor = (c: ReturnType<typeof useColors>): Record<string, string> => ({ flame: c.flame, ember: c.ember, cream: c.core, ink: c.ink, panel: c.panel });

function textStyle(layer: Layer, c: Palette, tokens: StyleTokens, f: { display: string; body: string; mono: string }): React.CSSProperties {
  const flame = c.flame;
  // The product's own text looks (white type, a spaced serif title, dark glass) or this style's.
  const classic = tokens.frame === "hud";
  const base: React.CSSProperties = {
    display: layer.style === "pill" ? "inline-block" : "block",
    color: classic ? "#fff" : c.text,
    fontWeight: classic ? 650 : Math.max(tokens.type.weight - 150, 400),
    lineHeight: 1.25,
    overflowWrap: "anywhere",
    fontSize: TEXT_SIZE[layer.size ?? "medium"] ?? TEXT_SIZE.medium,
    whiteSpace: "pre-wrap",
  };
  if (!classic) {
    const size = TEXT_SIZE[layer.size ?? "medium"] ?? TEXT_SIZE.medium;
    if (layer.style === "display") return { ...base, fontFamily: f.display, fontWeight: tokens.type.weight, letterSpacing: `${tokens.type.tracking}em`, textTransform: tokens.type.upper ? "uppercase" : "none", lineHeight: 1.05, fontSize: `calc(${size} * ${tokens.type.scale})`, color: c.text };
    if (layer.style === "glass") return { ...base, display: "inline-block", padding: "0.5em 1.3em", borderRadius: Math.min(tokens.shape.radius * 2, 99), background: alpha(c.panel, 0.92), border: `${Math.max(tokens.shape.border, 1)}px solid ${c.line}` };
    if (layer.style === "hud") return { ...base, fontFamily: f.mono, fontWeight: 500, letterSpacing: "0.16em", textTransform: "uppercase", color: flame, lineHeight: 1.3, fontSize: layer.size === "large" ? "1.5cqw" : layer.size === "medium" ? "1.2cqw" : "1cqw" };
    if (layer.style === "numeral") return { ...base, fontFamily: f.display, fontWeight: 800, fontSize: "26cqw", lineHeight: 0.85, letterSpacing: "-0.04em", color: "transparent", WebkitTextStroke: `0.18cqw ${alpha(flame, 0.35)}` };
    if (layer.style === "card") return { ...base, padding: "0.8em 1em", borderRadius: tokens.shape.radius, background: c.panel, border: `${tokens.shape.border}px solid ${c.line}`, boxShadow: tokens.shape.shadow === "hard" ? `${tokens.shape.border * 2}px ${tokens.shape.border * 2}px 0 ${c.text}` : tokens.shape.shadow === "soft" ? `0 8px 24px ${alpha(c.text, 0.12)}` : "none" };
    if (layer.style === "pill") return { ...base, padding: "0.4em 1em", borderRadius: 99, background: c.text, color: c.ink };
    return { ...base, fontFamily: f.body };
  }
  // The display look for titles: a serif, spaced out, in capitals, with a glow in the accent colour.
  if (layer.style === "display") return { ...base, fontFamily: '"Cinzel", Georgia, serif', fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: "#fff6da", textShadow: `0 6px 28px #000c, 0 0 36px ${alpha(flame, 0.4)}`, lineHeight: 1.08 };
  // Dark glass: for text over a picture or a moody backdrop, where a white pill would shout.
  if (layer.style === "glass") return { ...base, display: "inline-block", fontWeight: 600, padding: "0.5em 1.3em", borderRadius: 99, background: "#050d14b3", border: `1px solid ${alpha(flame, 0.45)}`, boxShadow: `0 10px 30px #0008, 0 0 24px ${alpha(flame, 0.14)}`, backdropFilter: "blur(8px)" };
  // A small mono label in the accent colour, spaced out in capitals: the kind of tag on a monitor screen (MODULE: BRAIN_MRI).
  if (layer.style === "hud") return { ...base, fontFamily: f.mono, fontWeight: 500, letterSpacing: "0.16em", textTransform: "uppercase", color: flame, lineHeight: 1.3, fontSize: layer.size === "large" ? "1.5cqw" : layer.size === "medium" ? "1.15cqw" : "0.9cqw" };
  // A giant outlined number, very faint, for behind a scene's words (03): it gives a text scene something to stand in front of.
  if (layer.style === "numeral") return { ...base, fontFamily: f.mono, fontWeight: 700, fontSize: "26cqw", lineHeight: 0.85, letterSpacing: "-0.04em", color: "transparent", WebkitTextStroke: `0.18cqw ${alpha(flame, 0.2)}`, textShadow: "none" };
  if (layer.style === "card") return { ...base, padding: "0.8em 1em", borderRadius: "0.6em", background: "#1b1a18f0", border: "1px solid #ffffff2b", boxShadow: "0 8px 24px #0006" };
  if (layer.style === "pill") return { ...base, padding: "0.4em 1em", borderRadius: 99, background: "#fffffff2", color: "#141413" };
  return base;
}

type Props = { layers: Layer[]; where: "behind" | "front"; ms: number; durationMs: number; pictures: Record<string, string> };

/**
 * A picture layer. With `fit_bottom` the picture keeps its own proportions but is made narrower until its bottom edge is above that line,
 * so a tall scan never runs into the caption under it. The box is centred on the width it would have had, so the layout stays balanced.
 */
const STAGE_RATIO = 1920 / 1080;
const FittedPicture: React.FC<{ layer: Layer; box: React.CSSProperties; src?: string; look: ReturnType<typeof layerMotion> | null; ms: number; flame: string; editing?: boolean }> = ({ layer, box, src, look, ms, flame, editing = false }) => {
  const aspect = useAspect(src);
  let width = layer.w / 100;
  if (layer.fit_bottom && aspect) {
    const room = layer.fit_bottom / 100 - layer.y / 100;
    const fitted = room / (STAGE_RATIO * aspect);
    if (fitted > 0 && fitted < width) width = fitted;
  }
  const left = layer.x / 100 + (layer.w / 100 - width) / 2;
  // Until the picture's proportions are known it cannot be sized, so it is not drawn yet (an export waits for this: see useAspect).
  const waiting = Boolean(layer.fit_bottom && src && aspect === null);
  const placed: React.CSSProperties = { ...box, width: `${width}%`, left: `${left}%`, ...(waiting ? { visibility: "hidden" as const } : {}) };
  return (
    <div data-layer-key={editing ? layer.key : undefined} style={layer.frame === false ? placed : { ...placed, overflow: "hidden", borderRadius: 14, boxShadow: `0 28px 70px #000b, 0 0 0 1px #ffffff1f, 0 0 60px ${alpha(flame, 0.16)}` }}>
      {src ? <Img src={src} alt={layer.alt ?? ""} style={{ display: "block", width: "100%", height: "auto", ...driftStyle(look) }} /> : null}
      {src && layer.heat ? <HeatOverlay heat={layer.heat} ms={editing ? 1e9 : Math.max(0, ms - (layer.start_ms ?? 0))} /> : null}
    </div>
  );
};
export const LayersView: React.FC<Props> = ({ layers, where, ms, durationMs, pictures }) => {
  const c = useColors();
  const tokens = useStyleTokens();
  const f = useFonts();
  const FILL = fillsFor(c);
  // In the editor every layer is drawn (one that is not on screen at the playhead is dimmed), and while the scene is settled each is in
  // its finished state, so there is something to point at. Outside the editor this is exactly what the export draws.
  const editor = useEditing();
  const editing = editor !== null;
  const settled = Boolean(editor?.settled);
  const shown = layers.filter((layer) => isBehind(layer) === (where === "behind") && (editing || layerVisible(layer, ms)));
  if (shown.length === 0) return null;
  return (
    <AbsoluteFill style={{ overflow: "hidden", pointerEvents: "none" }}>
      {shown.map((layer) => {
        const look = !settled && layer.animate ? layerMotion(layer, ms, layer.start_ms ?? 0, layer.end_ms ?? durationMs) : null;
        const moved: React.CSSProperties = look ? motionStyle(look) : {};
        const align = layer.kind === "text" ? (layer.align ?? "left") : undefined;
        const off = editing && !layerVisible(layer, ms);
        const box: React.CSSProperties = {
          position: "absolute",
          left: `${layer.x / 100}%`,
          top: `${layer.y / 100}%`,
          width: `${layer.w / 100}%`,
          ...(layer.kind === "shape" ? { height: `${(layer.h ?? 1000) / 100}%` } : { maxWidth: "100%" }),
          ...(align ? { textAlign: align as React.CSSProperties["textAlign"] } : {}),
          ...moved,
          opacity: ((layer.opacity ?? 100) / 100) * (Number(moved.opacity) || (moved.opacity === 0 ? 0 : 1)) * (off ? 0.35 : 1),
        };
        const mark = editing ? { "data-layer-key": layer.key, "data-layer-kind": layer.kind } : {};
        if (layer.kind === "image") {
          const src = layer.asset ? pictures[layer.asset] : undefined;
          return <FittedPicture key={layer.key} layer={layer} box={box} src={src} look={look} ms={ms} flame={c.flame} editing={editing} />;
        }
        if (layer.kind === "result" || layer.kind === "steps" || layer.kind === "stats") {
          // A block draws its own entrance from the time since its layer began; settled, that is long past.
          const since = settled ? 1e9 : Math.max(0, ms - (layer.start_ms ?? 0));
          return (
            <div key={layer.key} style={box} {...mark}>
              {layer.kind === "result" ? <ResultCard layer={layer} ms={since} c={c} /> : layer.kind === "steps" ? <StepCards layer={layer} ms={since} c={c} /> : <StatsRow layer={layer} ms={since} c={c} />}
            </div>
          );
        }
        if (layer.kind === "shape") {
          const fill = FILL[layer.fill ?? "flame"] ?? c.flame;
          return (
            <div key={layer.key} style={box} {...mark}>
              <span style={{ display: "block", width: "100%", height: "100%", background: fill, borderRadius: layer.shape === "ellipse" ? "50%" : (SHAPE_STYLE as Record<string, React.CSSProperties>)[layer.shape ?? ""] ? 0 : 8, ...((SHAPE_STYLE as Record<string, React.CSSProperties>)[layer.shape ?? ""] ?? {}), ...(layer.fill === "panel" ? { border: "1px solid #ece4d433" } : {}) }} />
            </div>
          );
        }
        const text = layer.text ?? "";
        const reveal = look && (layer.animate as { text?: string } | undefined)?.text ? revealedText(text, look.reveal, (layer.animate as { text: string }).text) : null;
        return (
          <div key={layer.key} style={box} {...mark}>
            <span style={{ ...textStyle(layer, c, tokens, f), ...driftStyle(look) }}>
              {reveal !== null ? (
                <>
                  {reveal}
                  <span style={{ visibility: "hidden" }}>{text.slice(reveal.length)}</span>
                </>
              ) : (
                text
              )}
            </span>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};