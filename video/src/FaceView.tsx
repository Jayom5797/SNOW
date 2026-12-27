import React from "react";
import { OffthreadVideo, Sequence } from "remotion";
import type { FaceLayout, VoicePart } from "./types";
import { msToFrames } from "./timing";
import { faceAspect, faceFilterFor, isFree, lightLayers } from "./viewer";
// The presenter's camera picture, drawn the way the player draws it (frontend/src/components/tours/PresenterFrame.jsx and the
// .stage__face rules in account.css): a preset corner and size, or a frame placed by hand, in a round, rounded or rectangle shape, with
// the mirror, the camera look and the lighting look. The layout is only styling, so changing it never touches the recording.
// "Beside the diagram" is drawn in the bottom right corner, as the studio's monitor draws it.
const PRESET_WIDTH: Record<string, number> = { small: 16, medium: 24, large: 34 };
type FrameProps = { layout: FaceLayout; width: number; editable?: boolean; children: React.ReactNode };
/**
 * The frame with its picture inside (`children`): the box, its shape and border, the mirror and the camera look on the picture, and the
 * lighting look over it. The export fills it with the recording's frames (FaceView) and the editor with a live <video> that follows the
 * playhead. With `editable`, the frame is tagged so the editor can find it, measure it and let it be dragged and resized.
 */
export const FaceFrame: React.FC<FrameProps> = ({ layout, width, editable = false, children }) => {
  const free = isFree(layout);
  const shape = layout.shape ?? "round";
  const k = width / 900;
  const margin = Math.round(14 * k);
  const corner = layout.corner === "side" ? "bottom-right" : (layout.corner ?? "bottom-right");
  const boxWidth = free ? (layout.w as number) / 100 : (PRESET_WIDTH[layout.size ?? "medium"] ?? PRESET_WIDTH.medium);
  const place: React.CSSProperties = free
    ? { left: `${(layout.x as number) / 100}%`, top: `${(layout.y as number) / 100}%` }
    : { ...(corner.startsWith("top") ? { top: margin } : { bottom: margin }), ...(corner.endsWith("left") ? { left: margin } : { right: margin }) };
  const radius = shape === "round" ? "50%" : shape === "rounded" ? "22%" : 8 * k;
  const filter = faceFilterFor(layout) as string | undefined;
  const overlays = lightLayers(layout) as React.CSSProperties[];
  return (
    <div
      data-face=""
      {...(editable ? { "data-face-key": "camera" } : {})}
      style={{ position: "absolute", ...place, width: `${boxWidth}%`, aspectRatio: String(faceAspect(shape)), overflow: "hidden", background: "#000", border: `${2 * k}px solid #ece4d440`, boxSizing: "border-box", borderRadius: radius, isolation: "isolate" }}
    >
      <div style={{ position: "absolute", inset: 0, transform: layout.mirror ? "scaleX(-1)" : undefined, filter }}>{children}</div>
      {overlays.map((style, i) => (
        <span key={i} aria-hidden="true" data-testid="face-light" style={{ position: "absolute", inset: 0, zIndex: 2, pointerEvents: "none", ...style }} />
      ))}
    </div>
  );
};
type Props = { layout: FaceLayout; src: string; parts: VoicePart[]; lead: number; fps: number; width: number };
/** The camera picture of a scene in the exported video: the SAME file as the narration, over the same parts, with no sound of its own. */
export const FaceView: React.FC<Props> = ({ layout, src, parts, lead, fps, width }) => (
  <FaceFrame layout={layout} width={width}>
    {parts.map((part, i) => (
      <Sequence key={i} from={lead + msToFrames(part.at, fps)} durationInFrames={Math.max(1, msToFrames(part.to - part.from, fps))} layout="none">
        <OffthreadVideo src={src} muted trimBefore={msToFrames(part.from, fps)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </Sequence>
    ))}
  </FaceFrame>
);
