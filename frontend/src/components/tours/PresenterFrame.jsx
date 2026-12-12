// Draws a diagram with a person's face on top of it, in the layout the creator chose:
//   corner  "top-left" | "top-right" | "bottom-left" | "bottom-right" | "side"
//   shape   "round" | "rounded" | "rectangle"
//   size    "small" | "medium" | "large"
//   mirror  flips the picture left to right
// The layout is only styling. The recording is not changed, so the layout can change later.
import { faceFilter } from "../../lib/look.js";
export default function PresenterFrame({ layout, face = null, children }) {
  const side = layout.corner === "side";
  return (
    <div className={`stage ${side && face ? "stage--side" : "stage--overlay"}`}>
      <div className="stage__diagram">{children}</div>
      {face ? (
        <div className={`stage__face stage__face--${layout.shape} stage__face--${layout.size} stage__face--${layout.corner}`} data-mirror={layout.mirror ? "true" : "false"} style={faceFilter(layout.look) ? { "--face-filter": faceFilter(layout.look) } : undefined}>
          {face}
        </div>
      ) : null}
    </div>
  );
}
