import React from "react";
import { Stage, Words, Label, Prop, cell } from "../../../src/kit";
export const Scene: React.FC<{ data: any; images: any }> = () => (
  <Stage>
    <Words text="Ghostlight Isles" x={cell(5, 1)} y={cell(5, 1)} w={1200} size={130} at={0} />
    <Label text="cell as x" x={cell(5, 3)} y={800} at={0} />
    <Words text="Right way" x={960} y={500} w={1200} size={100} at={0} />
  </Stage>
);