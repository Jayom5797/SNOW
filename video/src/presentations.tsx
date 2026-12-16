import React from "react";
import { AbsoluteFill } from "remotion";
import type { TransitionPresentation, TransitionPresentationComponentProps } from "@remotion/transitions";

// Our own presentations, for the effects Remotion's set does not have. Each is a function of the transition's progress (0 to 1).
type NoProps = Record<string, never>;

// A zoom between scenes: the outgoing scene grows a little and fades away, the incoming scene starts a little small and settles.
const ZoomPresentation: React.FC<TransitionPresentationComponentProps<NoProps>> = ({ children, presentationDirection, presentationProgress }) => {
  const entering = presentationDirection === "entering";
  const p = presentationProgress;
  const style: React.CSSProperties = entering ? { opacity: p, transform: `scale(${0.92 + 0.08 * p})` } : { opacity: 1 - p, transform: `scale(${1 + 0.06 * p})` };
  return <AbsoluteFill style={style}>{children}</AbsoluteFill>;
};
export const zoom = (): TransitionPresentation<NoProps> => ({ component: ZoomPresentation, props: {} });

// A blur dissolve: the outgoing scene softens as it goes, the incoming scene comes into focus.
const BlurPresentation: React.FC<TransitionPresentationComponentProps<NoProps>> = ({ children, presentationDirection, presentationProgress }) => {
  const entering = presentationDirection === "entering";
  const p = presentationProgress;
  const amount = entering ? (1 - p) * 22 : p * 22;
  return <AbsoluteFill style={{ opacity: entering ? p : 1 - p, filter: `blur(${amount.toFixed(2)}px)`, transform: `scale(${entering ? 1.05 - 0.05 * p : 1 + 0.04 * p})` }}>{children}</AbsoluteFill>;
};
export const blurIn = (): TransitionPresentation<NoProps> => ({ component: BlurPresentation, props: {} });
