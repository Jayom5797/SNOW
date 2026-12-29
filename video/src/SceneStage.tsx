import React from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { Backdrop } from "./Backdrop";
import { EditContext } from "./editing";
import { FaceFrame } from "./FaceView";
import { Finish } from "./Finish";
import { Hud } from "./Hud";
import { PaletteProvider } from "./palette";
import { SceneView } from "./SceneView";
import type { CaptionStyle, FaceLayout, ResolvedStyle, TourFx, VideoScene } from "./types";

// One scene, drawn by the same components as the export, for the editor. The editor owns the clock: it passes the time in the scene
// (`ms`) as a prop and the Player only ever shows one frame. Nothing here is a second renderer; it is the export's scene with the
// export's backdrop, finish and monitor frame around it.
//   editing   the editor's overlay is over the scene: layers are tagged so it can find them, and one that is off screen is dimmed
//   settled   the scene is paused at its start: everything is shown finished, so there is something to click on
export type StageInput = {
  scene: VideoScene;
  ms: number;
  editing: boolean;
  settled: boolean;
  pictures: Record<string, string>;
  captionStyle: CaptionStyle;
  fx: TourFx;
  style?: ResolvedStyle;
  title: string;
  sceneNumber: number;
  sceneCount: number;
  /** The presenter's camera: its layout and the live picture (a <video> the editor keeps on the playhead). Not part of the exported scene file. */
  face?: { layout: FaceLayout; node: React.ReactNode } | null;
};

export const SceneStage: React.FC<{ stage: StageInput }> = ({ stage }) => {
  const { width, height, fps } = useVideoConfig();
  const { scene, fx } = stage;
  const frame = Math.round((stage.ms / 1000) * fps);
  const view = <SceneView scene={scene} ms={stage.ms} width={width} height={height} pictures={stage.pictures} captionStyle={stage.captionStyle} fx={fx} overlay={stage.face ? <FaceFrame layout={stage.face.layout} width={width} editable={stage.editing}>{stage.face.node}</FaceFrame> : null} />;
  return (
    <PaletteProvider accent={fx.accent} style={stage.style?.tokens}>
      <AbsoluteFill>
        {fx.backdrop ? <Backdrop kind={fx.backdrop} frame={frame} fps={fps} width={width} height={height} /> : null}
        {stage.editing ? <EditContext.Provider value={{ settled: stage.settled }}>{view}</EditContext.Provider> : view}
        <Finish fx={fx} frame={frame} width={width} height={height} overlaps={[]} />
        {fx.hud ? <Hud title={stage.title} frame={frame} totalFrames={Math.max(Math.round((scene.durationMs / 1000) * fps), 2)} scene={stage.sceneNumber} scenes={stage.sceneCount} width={width} height={height} /> : null}
      </AbsoluteFill>
    </PaletteProvider>
  );
};
