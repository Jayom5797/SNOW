import React from "react";
import { Composition } from "remotion";
import { resolveVideo } from "./build";
import { loadVideoFonts } from "./fonts";
import { SAMPLE_FX_TOUR, SAMPLE_TOUR } from "./sample";
import { GHOSTLIGHT_TOUR } from "./sample-ghostlight";
import { PLANNED_TOUR } from "./sample-planned";
import { NEUROSIGHT_TOUR } from "./sample-neurosight";
import { videoFrames } from "./timing";
import { TourComposition } from "./TourComposition";
import { EMPTY_SCENE_JS, SceneCodeStage, type SceneCodeInput } from "./SceneHost";
import { FPS, HEIGHT, WIDTH } from "./theme";
import type { TourVideo } from "./types";

loadVideoFonts();

// `video` is a TourVideo (resolveVideo() of a tour). The exporter passes it as input props; Studio shows the sample.
const sample = resolveVideo(SAMPLE_TOUR);
const sampleFx = resolveVideo(SAMPLE_FX_TOUR);
const ghostlight = resolveVideo(GHOSTLIGHT_TOUR);
const planned = resolveVideo(PLANNED_TOUR);
const neurosight = resolveVideo(NEUROSIGHT_TOUR);
const Wrapper: React.FC<{ video: TourVideo }> = ({ video }) => <TourComposition video={video} />;

export const Root: React.FC = () => (
  <>
  <Composition
    id="TourVideo"
    component={Wrapper}
    durationInFrames={videoFrames(sample)}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    defaultProps={{ video: sample }}
    calculateMetadata={({ props }) => ({ durationInFrames: videoFrames(props.video), fps: props.video.fps, width: props.video.width, height: props.video.height })}
  />
  {/* One scene written as code (task 50). The scene arrives as compiled JavaScript in the input props; see SceneHost.tsx for how it is run. */}
  <Composition
    id="SceneCode"
    component={SceneCodeStage}
    durationInFrames={300}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    defaultProps={{ js: EMPTY_SCENE_JS, images: {}, data: null, frames: 300, index: 1, count: 1 } satisfies SceneCodeInput}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.max(30, props.frames) })}
  />
  <Composition
    id="TourVideoFx"
    component={Wrapper}
    durationInFrames={videoFrames(sampleFx)}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    defaultProps={{ video: sampleFx }}
    calculateMetadata={({ props }) => ({ durationInFrames: videoFrames(props.video), fps: props.video.fps, width: props.video.width, height: props.video.height })}
  />
  <Composition
    id="GhostlightIsles"
    component={Wrapper}
    durationInFrames={videoFrames(ghostlight)}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    defaultProps={{ video: ghostlight }}
    calculateMetadata={({ props }) => ({ durationInFrames: videoFrames(props.video), fps: props.video.fps, width: props.video.width, height: props.video.height })}
  />
  <Composition
    id="PlannedVideo"
    component={Wrapper}
    durationInFrames={videoFrames(planned)}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    defaultProps={{ video: planned }}
    calculateMetadata={({ props }) => ({ durationInFrames: videoFrames(props.video), fps: props.video.fps, width: props.video.width, height: props.video.height })}
  />
  <Composition
    id="NeuroSight"
    component={Wrapper}
    durationInFrames={videoFrames(neurosight)}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    defaultProps={{ video: neurosight }}
    calculateMetadata={({ props }) => ({ durationInFrames: videoFrames(props.video), fps: props.video.fps, width: props.video.width, height: props.video.height })}
  />
  </>
);
