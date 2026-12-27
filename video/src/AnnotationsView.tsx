import React from "react";
import type { AnnotationEvent } from "./types";
import { annotationsAt } from "./viewer";
// The presenter's pointer, click ripples and pen strokes, as they were `ms` into the scene. The same rules as the player's layer
// (frontend/src/components/tours/AnnotationLayer.jsx, frontend/src/lib/annotations.js), drawn at the video's size: the sizes in the
// player are in screen pixels for a stage about 900 wide, so they are scaled by width / 900.
type Props = { events: AnnotationEvent[] | undefined; ms: number; width: number };
type Point = { x: number; y: number };
export const AnnotationsView: React.FC<Props> = ({ events, ms, width }) => {
  if (!events || events.length === 0) return null;
  const { pointer, clicks, strokes } = annotationsAt(events, ms) as {
    pointer: Point | null;
    clicks: (Point & { progress: number })[];
    strokes: { color: string; fade: number; points: Point[] }[];
  };
  if (!pointer && clicks.length === 0 && strokes.length === 0) return null;
  const k = width / 900;
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }} data-annotations="">
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        {strokes.map((stroke, index) => (
          <polyline key={index} points={stroke.points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke={stroke.color} strokeWidth={4 * k} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={1 - stroke.fade} />
        ))}
      </svg>
      {clicks.map((click, index) => (
        <span key={index} style={{ position: "absolute", left: `${click.x * 100}%`, top: `${click.y * 100}%`, width: 56 * k, height: 56 * k, borderRadius: "50%", border: `${3 * k}px solid #ff3b30`, boxSizing: "border-box", opacity: 1 - click.progress, transform: `translate(-50%, -50%) scale(${0.4 + click.progress * 1.6})` }} />
      ))}
      {pointer ? (
        <span style={{ position: "absolute", left: `${pointer.x * 100}%`, top: `${pointer.y * 100}%`, width: 18 * k, height: 18 * k, margin: `${-9 * k}px 0 0 ${-9 * k}px`, borderRadius: "50%", background: "#ff3b30", border: `${2 * k}px solid #fff`, boxSizing: "border-box", boxShadow: `0 0 ${14 * k}px #ff3b30cc` }} />
      ) : null}
    </div>
  );
};
