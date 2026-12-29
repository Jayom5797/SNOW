import React from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { AnnotationsView } from "./AnnotationsView";
import { Captions } from "./Captions";
import { CodeView } from "./CodeView";
import { DesignedSceneFrame } from "./DesignedSceneFrame";
import { DiagramView } from "./DiagramView";
import { LayersView } from "./LayersView";
import { alpha } from "./theme";
import { useColors, useFonts, useStyleTokens } from "./palette";
import { StyleBackdrop } from "./StyleBackdrop";
import { StyleFrame } from "./StyleFrame";
import { CameraMotionBlur } from "@remotion/motion-blur";
import type { CaptionStyle, TourFx, VideoScene } from "./types";
import { cameraLook, cameraStyle } from "./viewer";

// One scene at one moment, `ms` into the scene as it is heard. Order, back to front: the background, pictures and text set behind
// the diagram, the diagram or the code, pictures and text in front, then the captions. A camera move carries everything but the
// captions. A scene with code steps shows the code; otherwise it shows its diagram (a scene is one or the other).
type Props = { scene: VideoScene; ms: number; width: number; height: number; pictures: Record<string, string>; captionStyle: CaptionStyle; fx?: TourFx; designedPictures?: Record<string, string>; sceneNumber?: number; sceneCount?: number; overlay?: React.ReactNode };

export const SceneView: React.FC<Props> = ({ scene, ms, width, height, pictures, captionStyle, fx = {}, designedPictures = {}, sceneNumber = 1, sceneCount = 1, overlay = null }) => {
  // A scene with no camera move of its own can breathe: a very slow push-in, so nothing on screen is ever fully still.
  // A caption laid along the bottom of the stage (a pill, a line) must not sit on the diagram: the diagram is fitted into the part above it.
  const captionBelow = Boolean(scene.diagram) && scene.layers.some((layer) => layer.kind === "text" && !layer.behind && layer.y >= 7500);
  const camera = scene.camera ?? (fx.breathe && (scene.diagram || scene.code) ? { move: "push-in", amount: 4 } : null);
  const c = useColors();
  const f = useFonts();
  const tokens = useStyleTokens();
  const { fps } = useVideoConfig();
  const classicBackdrop = tokens.backdrop.kind === "gradient";
  const look = cameraLook(camera, ms, 0, scene.durationMs);
  const move = cameraStyle(look) as React.CSSProperties | null;
  return (
    <AbsoluteFill style={{ background: fx.backdrop ? "transparent" : c.ink, containerType: "inline-size", overflow: "hidden", fontFamily: f.body }}>
      {fx.backdrop ? null : !classicBackdrop ? <StyleBackdrop frame={Math.round((ms / 1000) * fps)} fps={fps} width={width} height={height} /> : <AbsoluteFill style={{ background: `radial-gradient(60% 55% at 50% 38%, ${alpha(c.ember, 0.12)}, transparent 70%), radial-gradient(40% 40% at 85% 90%, ${alpha(c.flame, 0.08)}, transparent 70%)` }} />}
      <Moving blur={fx.motion_blur} style={move ?? undefined}>
        {scene.composition ? (
          // A designed scene replaces the diagram, the code and the layers (they stay in the tour as its simple version).
          <DesignedSceneFrame composition={scene.composition} pictures={designedPictures} ms={ms} durationMs={scene.durationMs} index={sceneNumber} count={sceneCount} />
        ) : (
          <>
            <LayersView layers={scene.layers} where="behind" ms={ms} durationMs={scene.durationMs} pictures={pictures} />
            {scene.code ? (
              <CodeView steps={scene.code} ms={ms} durationMs={scene.durationMs} width={width} height={height} margin={fx.hud ? Math.round((width / 1920) * 56) : 0} />
            ) : scene.diagram ? (
              <DiagramView diagram={scene.diagram} highlights={scene.highlights} ms={ms} width={width} height={Math.round(height * (captionBelow ? 0.76 : 1))} glow={fx.glow} clean={fx.clean_boxes} />
            ) : null}
            <LayersView layers={scene.layers} where="front" ms={ms} durationMs={scene.durationMs} pictures={pictures} />
          </>
        )}
      </Moving>
      {!scene.composition && !fx.hud && tokens.frame !== "hud" && tokens.frame !== "none" ? <StyleFrame left={scene.title} right={`${String(sceneNumber).padStart(2, "0")} / ${String(sceneCount).padStart(2, "0")}`} progress={ms / Math.max(scene.durationMs, 1)} width={width} height={height} /> : null}
      {overlay}
      <AnnotationsView events={scene.annotations} ms={ms} width={width} />
      <Captions segments={scene.segments} ms={ms} look={captionStyle} />
    </AbsoluteFill>
  );
};


// Everything that moves with the camera. With motion blur on, the frame is drawn several times across a short shutter time and blended,
// so fast things smear the way they do through a real lens. It costs one draw per sample, so the export is slower.
const SAMPLES = { light: 6, strong: 12 } as const;
const Moving: React.FC<{ blur?: TourFx["motion_blur"]; style?: React.CSSProperties; children: React.ReactNode }> = ({ blur, style, children }) => {
  const inner = <AbsoluteFill style={style}>{children}</AbsoluteFill>;
  if (!blur) return inner;
  return (
    <CameraMotionBlur samples={SAMPLES[blur]} shutterAngle={blur === "strong" ? 220 : 160}>
      {inner}
    </CameraMotionBlur>
  );
};