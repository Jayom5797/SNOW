import React from "react";
import { Stage, Backdrop, Prop, Label, PROP_NAMES } from "../../../src/kit";

// A contact sheet of every prop, to look at the drawings.
export const Scene: React.FC<{ data: any; images: any }> = () => {
  const cols = 8;
  return (
    <Stage background="none" vignette={false}>
      <Backdrop kind="paper" />
      {PROP_NAMES.map((name: string, i: number) => {
        const x = 150 + (i % cols) * 232;
        const y = 150 + Math.floor(i / cols) * 200;
        return (
          <React.Fragment key={name}>
            <Prop name={name} x={x} y={y} size={130} enter="fade" at={0} over={0.1} />
            <Label text={name} x={x} y={y + 84} size={22} at={0} />
          </React.Fragment>
        );
      })}
    </Stage>
  );
};
