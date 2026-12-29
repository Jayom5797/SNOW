import React from "react";
import { alpha } from "./theme";
import { useColors, useFonts, useStyleTokens } from "./palette";
import { StyleFrame } from "./StyleFrame";

// A monitor frame over every scene: viewfinder corners, the video's name top left, "03 / 09" top right, and a thin progress line along
// the bottom. It gives text-only scenes a place to be (a screen, not a slide) and tells the viewer how far through they are.
// Everything is a function of the frame, so a still of any frame is exact.
type Props = { title: string; frame: number; totalFrames: number; scene: number; scenes: number; width: number; height: number };

export const Hud: React.FC<Props> = ({ title, frame, totalFrames, scene, scenes, width, height }) => {
  const c = useColors();
  const f = useFonts();
  const tokens = useStyleTokens();
  if (tokens.frame !== "hud") {
    return <StyleFrame left={title} right={`${String(scene).padStart(2, "0")} / ${String(scenes).padStart(2, "0")}`} progress={frame / Math.max(totalFrames - 1, 1)} width={width} height={height} />;
  }
  const unit = width / 1920;
  const inset = 44 * unit;
  const arm = 34 * unit;
  const ink = alpha(c.flame, 0.55);
  const label: React.CSSProperties = { position: "absolute", fontFamily: f.mono, fontSize: 15 * unit, letterSpacing: `${0.2 * 15 * unit}px`, textTransform: "uppercase", color: alpha(c.flame, 0.75), whiteSpace: "nowrap" };
  const progress = Math.min(Math.max(frame / Math.max(totalFrames - 1, 1), 0), 1);
  const corner = (x: "left" | "right", y: "top" | "bottom") => (
    <span
      key={`${x}${y}`}
      style={{ position: "absolute", [x]: inset, [y]: inset, width: arm, height: arm, borderColor: ink, borderStyle: "solid", borderWidth: 0, [`border${y === "top" ? "Top" : "Bottom"}Width`]: 2 * unit, [`border${x === "left" ? "Left" : "Right"}Width`]: 2 * unit } as React.CSSProperties}
    />
  );
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }} data-testid="hud">
      {corner("left", "top")}
      {corner("right", "top")}
      {corner("left", "bottom")}
      {corner("right", "bottom")}
      <span style={{ ...label, left: inset + arm + 18 * unit, top: inset - 2 * unit }}>{title}</span>
      <span style={{ ...label, right: inset + arm + 18 * unit, top: inset - 2 * unit }}>
        {pad(scene)} / {pad(scenes)}
      </span>
      <span style={{ position: "absolute", left: inset + arm + 18 * unit, right: inset + arm + 18 * unit, bottom: inset + 6 * unit, height: 2 * unit, background: alpha(c.flame, 0.14) }}>
        <span style={{ display: "block", width: `${progress * 100}%`, height: "100%", background: c.flame, boxShadow: `0 0 ${8 * unit}px ${alpha(c.flame, 0.7)}` }} />
      </span>
    </div>
  );
};
