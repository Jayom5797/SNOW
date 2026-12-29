import React from "react";
import { alpha } from "./theme";
import { useColors, useFonts, useStyleTokens } from "./palette";
// The furniture a style puts round a scene: a small label on each side and a progress mark. Each frame kind is its own object, not a recolour:
//   hud       corner brackets, mono labels, a glowing progress line (the product's own look)
//   none      nothing
//   rule      a magazine running head: a hairline across the page, folio on the right
//   grid      a Swiss index: a heavy bar, the number set large, a flat progress bar
//   terminal  a bordered title bar with brackets and a block progress readout
//   tape      a strip of tape holding a label, a round badge, a chunky progress bar
// `left` is the scene's kicker (what it is about) and `right` its place in the film ("03 / 08"). Both are plain text from the video.
type Props = { left?: string; right?: string; progress: number; width: number; height: number };
export const StyleFrame: React.FC<Props> = ({ left, right, progress, width, height }) => {
  const { frame, shape, type } = useStyleTokens();
  const c = useColors();
  const f = useFonts();
  const unit = width / 1920;
  const inset = 44 * unit;
  const mono: React.CSSProperties = { fontFamily: f.mono, fontSize: 18 * unit, letterSpacing: 3 * unit, textTransform: "uppercase", whiteSpace: "nowrap" };
  const bar = Math.min(Math.max(progress, 0), 1);
  if (frame === "none") return null;
  if (frame === "rule") {
    return (
      <>
        <div style={{ position: "absolute", left: 110 * unit, right: 110 * unit, top: 40 * unit, height: 0, borderTop: `${2 * unit}px solid ${c.text}` }} />
        {left ? <span style={{ ...mono, fontSize: 15 * unit, position: "absolute", left: 110 * unit, top: 12 * unit, color: c.text }}>{left}</span> : null}
        {right ? <span style={{ ...mono, fontSize: 15 * unit, position: "absolute", right: 110 * unit, top: 12 * unit, color: c.flame }}>{right}</span> : null}
        <div style={{ position: "absolute", left: 110 * unit, right: 110 * unit, bottom: 14 * unit, height: 2 * unit, background: alpha(c.text, 0.15) }}>
          <div style={{ width: `${bar * 100}%`, height: "100%", background: c.text }} />
        </div>
      </>
    );
  }
  if (frame === "grid") {
    return (
      <>
        {left ? <span style={{ ...mono, fontSize: 15 * unit, position: "absolute", left: 110 * unit, top: 10 * unit, color: c.text, fontWeight: 700 }}>{left}</span> : null}
        {right ? <span style={{ ...mono, fontSize: 15 * unit, position: "absolute", right: 110 * unit, top: 10 * unit, color: c.flame, fontWeight: 700 }}>{right}</span> : null}
        <div style={{ position: "absolute", left: 110 * unit, right: 110 * unit, bottom: 14 * unit, height: 8 * unit, background: alpha(c.text, 0.12) }}>
          <div style={{ width: `${bar * 100}%`, height: "100%", background: c.flame }} />
        </div>
      </>
    );
  }
  if (frame === "terminal") {
    const blocks = 24;
    const on = Math.round(bar * blocks);
    return (
      <>
        <div style={{ position: "absolute", left: 110 * unit, right: 110 * unit, top: 8 * unit, height: 34 * unit, border: `${shape.border * unit}px solid ${alpha(c.flame, 0.8)}`, borderRadius: shape.radius * unit, display: "flex", alignItems: "center", justifyContent: "space-between", padding: `0 ${18 * unit}px`, boxSizing: "border-box", boxShadow: `0 0 ${14 * unit}px ${alpha(c.flame, 0.35)}` }}>
          <span style={{ ...mono, color: c.flame }}>{`[ ${left ?? "scene"} ]`}</span>
          <span style={{ ...mono, color: c.ember }}>{right ?? ""}</span>
        </div>
        <span style={{ ...mono, fontSize: 14 * unit, position: "absolute", left: 110 * unit, bottom: 8 * unit, color: c.ember, letterSpacing: 2 * unit }}>{`${"█".repeat(on)}${"░".repeat(blocks - on)}`}</span>
      </>
    );
  }
  if (frame === "tape") {
    return (
      <>
        {left ? (
          <span style={{ position: "absolute", left: 100 * unit, top: 6 * unit, transform: "rotate(-2deg)", background: c.warn, color: "#1c1c28", fontFamily: f.display, fontWeight: 800, fontSize: 16 * unit, padding: `${3 * unit}px ${16 * unit}px`, borderRadius: 4 * unit, boxShadow: `${3 * unit}px ${3 * unit}px 0 ${alpha(c.text, 0.9)}`, whiteSpace: "nowrap", textTransform: type.upper ? "uppercase" : "none" }}>{left}</span>
        ) : null}
        {right ? (
          <span style={{ position: "absolute", right: 100 * unit, top: 6 * unit, background: c.flame, color: "#ffffff", fontFamily: f.display, fontWeight: 800, fontSize: 16 * unit, padding: `${3 * unit}px ${14 * unit}px`, borderRadius: 999, border: `${3 * unit}px solid ${c.text}`, boxShadow: `${3 * unit}px ${3 * unit}px 0 ${c.text}`, whiteSpace: "nowrap" }}>{right}</span>
        ) : null}
        <div style={{ position: "absolute", left: 110 * unit, right: 110 * unit, bottom: 12 * unit, height: 12 * unit, borderRadius: 999, border: `${3 * unit}px solid ${c.text}`, background: c.panel, overflow: "hidden", boxSizing: "border-box" }}>
          <div style={{ width: `${bar * 100}%`, height: "100%", background: c.ember }} />
        </div>
      </>
    );
  }
  // hud
  const arm = 34 * unit;
  const corners = (["left", "right"] as const).flatMap((x) =>
    (["top", "bottom"] as const).map((y) => (
      <span key={`${x}${y}`} style={{ position: "absolute", [x]: inset, [y]: inset, width: arm, height: arm, borderStyle: "solid", borderColor: alpha(c.flame, 0.55), borderWidth: 0, [`border${y === "top" ? "Top" : "Bottom"}Width`]: 2 * unit, [`border${x === "left" ? "Left" : "Right"}Width`]: 2 * unit }} />
    )),
  );
  const label: React.CSSProperties = { ...mono, position: "absolute", top: inset - 2 * unit, color: alpha(c.flame, 0.8) };
  return (
    <>
      {corners}
      {left ? <span style={{ ...label, left: inset + arm + 18 * unit }}>{left}</span> : null}
      {right ? <span style={{ ...label, right: inset + arm + 18 * unit }}>{right}</span> : null}
      <div style={{ position: "absolute", left: inset + arm + 18 * unit, right: inset + arm + 18 * unit, bottom: inset + 6 * unit, height: 2 * unit, background: alpha(c.flame, 0.14) }}>
        <div style={{ width: `${bar * 100}%`, height: "100%", background: c.flame, boxShadow: `0 0 ${8 * unit}px ${alpha(c.flame, 0.7)}` }} />
      </div>
    </>
  );
};
