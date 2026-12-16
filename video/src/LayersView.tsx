import React from "react";
import { AbsoluteFill, Img } from "remotion";
import { COLORS, alpha } from "./theme";
import { useColors } from "./palette";
import type { Layer } from "./types";
import { SHAPE_STYLE, driftStyle, isBehind, layerMotion, layerVisible, motionStyle, revealedText } from "./viewer";

// The pictures, text and shapes a creator lays over a scene. Same rules as the viewer's StageLayers (frontend/src/components/studio):
// positions are tenths of a percent of the stage, text sizes are a share of the stage's width, motion is a function of time.
const TEXT_SIZE: Record<string, string> = { small: "2.2cqw", medium: "3.2cqw", large: "5cqw" };
const fillsFor = (c: ReturnType<typeof useColors>): Record<string, string> => ({ flame: c.flame, ember: c.ember, cream: c.core, ink: c.ink, panel: c.panel });

function textStyle(layer: Layer, flame: string): React.CSSProperties {
  const base: React.CSSProperties = {
    display: layer.style === "pill" ? "inline-block" : "block",
    color: "#fff",
    fontWeight: 650,
    lineHeight: 1.25,
    overflowWrap: "anywhere",
    fontSize: TEXT_SIZE[layer.size ?? "medium"] ?? TEXT_SIZE.medium,
    whiteSpace: "pre-wrap",
  };
  // The display look for titles: a serif, spaced out, in capitals, with a glow in the accent colour.
  if (layer.style === "display") return { ...base, fontFamily: '"Cinzel", Georgia, serif', fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: "#fff6da", textShadow: `0 6px 28px #000c, 0 0 36px ${alpha(flame, 0.4)}`, lineHeight: 1.08 };
  // Dark glass: for text over a picture or a moody backdrop, where a white pill would shout.
  if (layer.style === "glass") return { ...base, display: "inline-block", fontWeight: 600, padding: "0.5em 1.3em", borderRadius: 99, background: "#050d14b3", border: `1px solid ${alpha(flame, 0.45)}`, boxShadow: `0 10px 30px #0008, 0 0 24px ${alpha(flame, 0.14)}`, backdropFilter: "blur(8px)" };
  if (layer.style === "card") return { ...base, padding: "0.8em 1em", borderRadius: "0.6em", background: "#1b1a18f0", border: "1px solid #ffffff2b", boxShadow: "0 8px 24px #0006" };
  if (layer.style === "pill") return { ...base, padding: "0.4em 1em", borderRadius: 99, background: "#fffffff2", color: "#141413" };
  return base;
}

type Props = { layers: Layer[]; where: "behind" | "front"; ms: number; durationMs: number; pictures: Record<string, string> };

export const LayersView: React.FC<Props> = ({ layers, where, ms, durationMs, pictures }) => {
  const c = useColors();
  const FILL = fillsFor(c);
  const shown = layers.filter((layer) => isBehind(layer) === (where === "behind") && layerVisible(layer, ms));
  if (shown.length === 0) return null;
  return (
    <AbsoluteFill style={{ overflow: "hidden", pointerEvents: "none" }}>
      {shown.map((layer) => {
        const look = layer.animate ? layerMotion(layer, ms, layer.start_ms ?? 0, layer.end_ms ?? durationMs) : null;
        const moved: React.CSSProperties = look ? motionStyle(look) : {};
        const align = layer.kind === "text" ? (layer.align ?? "left") : undefined;
        const box: React.CSSProperties = {
          position: "absolute",
          left: `${layer.x / 100}%`,
          top: `${layer.y / 100}%`,
          width: `${layer.w / 100}%`,
          ...(layer.kind === "shape" ? { height: `${(layer.h ?? 1000) / 100}%` } : { maxWidth: "100%" }),
          ...(align ? { textAlign: align as React.CSSProperties["textAlign"] } : {}),
          ...moved,
          opacity: ((layer.opacity ?? 100) / 100) * (Number(moved.opacity) || (moved.opacity === 0 ? 0 : 1)),
        };
        if (layer.kind === "image") {
          const src = layer.asset ? pictures[layer.asset] : undefined;
          return (
            <div key={layer.key} style={layer.frame === false ? box : { ...box, overflow: "hidden", borderRadius: 14, boxShadow: `0 28px 70px #000b, 0 0 0 1px #ffffff1f, 0 0 60px ${alpha(c.flame, 0.16)}` }}>
              {src ? <Img src={src} alt={layer.alt ?? ""} style={{ display: "block", width: "100%", height: "auto", ...driftStyle(look) }} /> : null}
            </div>
          );
        }
        if (layer.kind === "shape") {
          const fill = FILL[layer.fill ?? "flame"] ?? c.flame;
          return (
            <div key={layer.key} style={box}>
              <span style={{ display: "block", width: "100%", height: "100%", background: fill, borderRadius: layer.shape === "ellipse" ? "50%" : (SHAPE_STYLE as Record<string, React.CSSProperties>)[layer.shape ?? ""] ? 0 : 8, ...((SHAPE_STYLE as Record<string, React.CSSProperties>)[layer.shape ?? ""] ?? {}), ...(layer.fill === "panel" ? { border: "1px solid #ece4d433" } : {}) }} />
            </div>
          );
        }
        const text = layer.text ?? "";
        const reveal = look && (layer.animate as { text?: string } | undefined)?.text ? revealedText(text, look.reveal, (layer.animate as { text: string }).text) : null;
        return (
          <div key={layer.key} style={box}>
            <span style={{ ...textStyle(layer, c.flame), ...driftStyle(look) }}>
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

