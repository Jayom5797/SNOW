import React from "react";
import { Stage, Backdrop, Material, Prop, Draw, BACKDROP_KINDS, MATERIAL_KINDS } from "../../../src/kit";

// Every backdrop as a small tile, and every material on the same small drawing, to look at them.
export const Scene: React.FC<{ data: any; images: any }> = () => {
  const k = 0.2;
  return (
    <Stage background="none" vignette={false}>
      {BACKDROP_KINDS.map((kind: string, i: number) => (
        <div key={kind} style={{ position: "absolute", left: 40 + (i % 5) * 372, top: 30 + Math.floor(i / 5) * 230, width: 1920 * k, height: 1080 * k, overflow: "hidden", outline: "2px solid #888" }}>
          <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, transform: `scale(${k})`, transformOrigin: "0 0" }}>
            <Backdrop kind={kind as any} />
            <Prop name="lighthouse" x={960} y={560} size={520} enter="fade" at={0} />
          </div>
        </div>
      ))}
      {MATERIAL_KINDS.map((kind: string, i: number) => (
        <div key={kind} style={{ position: "absolute", left: 40 + i * 262, top: 520, width: 240, height: 300, overflow: "hidden", outline: "2px solid #888" }}>
          <div style={{ position: "absolute", left: -(960 - 120), top: -(540 - 150), width: 1920, height: 1080 }}>
            <Material kind={kind as any} strength={1}>
              <Prop name="boat" x={960} y={520} size={220} enter="fade" at={0} />
              <Prop name="sun" x={1040} y={440} size={90} enter="fade" at={0} />
            </Material>
          </div>
        </div>
      ))}
      <Draw d="M60 940 C400 840 700 1040 1000 930 S1500 860 1860 950" at={0} over={0.2} width={8} glow />
    </Stage>
  );
};
