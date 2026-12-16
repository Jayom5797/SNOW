import React from "react";
import { AbsoluteFill } from "remotion";
import type { TourFx } from "./types";
import { alpha } from "./theme";
import { useColors } from "./palette";

// Finishing touches over the whole video (drawn once, above every scene): darker corners, film grain, and a light that sweeps across
// during each change of scene. All are functions of the frame.
export type Overlap = { start: number; length: number };
type Props = { fx: TourFx; frame: number; width: number; height: number; overlaps: Overlap[] };

export const Finish: React.FC<Props> = ({ fx, frame, width, height, overlaps }) => {
  const c = useColors();
  const sweep = fx.leaks ? overlaps.find((o) => frame >= o.start && frame <= o.start + o.length) : undefined;
  const p = sweep ? (frame - sweep.start) / Math.max(1, sweep.length) : 0;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {fx.vignette ? <AbsoluteFill style={{ background: "radial-gradient(75% 75% at 50% 50%, transparent 55%, #000000a8 100%)" }} /> : null}
      {sweep ? (
        <AbsoluteFill
          style={{
            mixBlendMode: "screen",
            opacity: Math.sin(Math.PI * p) * 0.7,
            background: `linear-gradient(105deg, transparent ${p * 140 - 50}%, ${alpha(c.flame, 0.33)} ${p * 140 - 28}%, #ffd9a066 ${p * 140 - 18}%, ${alpha(c.ember, 0.27)} ${p * 140 - 6}%, transparent ${p * 140 + 14}%)`,
          }}
        />
      ) : null}
      {fx.grain ? (
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, mixBlendMode: "overlay", opacity: 0.16 }}>
          <filter id="grain">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={frame % 9} stitchTiles="stitch" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <rect width={width} height={height} filter="url(#grain)" />
        </svg>
      ) : null}
    </AbsoluteFill>
  );
};
