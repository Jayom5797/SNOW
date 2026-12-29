import React from "react";
import { AbsoluteFill, Html5Audio, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { TransitionSeries, linearTiming, type TransitionPresentation } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { slide } from "@remotion/transitions/slide";
import { wipe } from "@remotion/transitions/wipe";
import { cube } from "@remotion/transitions/cube";
import { clockWipe } from "@remotion/transitions/clock-wipe";
import { flip } from "@remotion/transitions/flip";
import { iris } from "@remotion/transitions/iris";
import { pushCut } from "@remotion/transitions/push-cut";
import { Backdrop } from "./Backdrop";
import { PaletteProvider } from "./palette";
import { FaceView } from "./FaceView";
import { Finish } from "./Finish";
import { Hud } from "./Hud";
import { blurIn, zoom } from "./presentations";
import { SceneView } from "./SceneView";
import { msToFrames, planTiming } from "./timing";
import type { TourVideo, VideoScene } from "./types";

// The whole video. Each scene is a TransitionSeries.Sequence; a transition overlaps two scenes, and planTiming() decides how the
// overlap is shared so the narration of one scene ends before the next one's starts (timing.ts).

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const presentationFor = (type: TourVideo["transition"]["type"], width: number, height: number): TransitionPresentation<any> => {
  if (type === "slide") return slide({ direction: "from-right" });
  if (type === "wipe") return wipe({ direction: "from-left" });
  if (type === "zoom") return zoom();
  if (type === "blur") return blurIn();
  if (type === "flip") return flip({ direction: "from-right" });
  if (type === "cube") return cube({ direction: "from-right" });
  if (type === "iris") return iris({ width, height });
  if (type === "clock") return clockWipe({ width, height });
  if (type === "push") return pushCut({});
  return fade();
};
type SceneProps = { scene: VideoScene; lead: number; video: TourVideo; number: number };

const SceneBody: React.FC<SceneProps> = ({ scene, lead, video, number }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  // Time in the scene as it is heard: 0 when the scene's own time starts, which is after the part shared with the previous scene.
  const ms = Math.min(Math.max(((frame - lead) / fps) * 1000, 0), scene.durationMs);
  return (
    <>
      <SceneView scene={scene} ms={ms} width={width} height={height} pictures={video.pictures} captionStyle={video.captionStyle} fx={video.fx} designedPictures={video.designedPictures} sceneNumber={number} sceneCount={video.scenes.length} overlay={scene.face && scene.voice ? <FaceView layout={scene.face} src={scene.voice.src} parts={scene.voice.parts} lead={lead} fps={fps} width={width} /> : null} />
      {scene.voice
        ? scene.voice.parts.map((part, i) => {
            const length = Math.max(1, msToFrames(part.to - part.from, fps));
            return (
              <Sequence key={i} from={lead + msToFrames(part.at, fps)} durationInFrames={length} layout="none">
                <Html5Audio src={scene.voice!.src} trimBefore={msToFrames(part.from, fps)} />
              </Sequence>
            );
          })
        : null}
    </>
  );
};

export const TourComposition: React.FC<{ video: TourVideo }> = ({ video }) => {
  const frame = useCurrentFrame();
  const plan = planTiming(video.scenes, video.transition, video.fps);
  // TransitionSeries reads its direct children, so they are built as one flat list (no fragments).
  const children: React.ReactElement[] = [];
  video.scenes.forEach((scene, i) => {
    if (i > 0 && plan.overlaps[i - 1] > 0) {
      children.push(<TransitionSeries.Transition key={`t-${scene.key}`} presentation={presentationFor(video.transition.type, video.width, video.height)} timing={linearTiming({ durationInFrames: plan.overlaps[i - 1] })} />);
    }
    children.push(
      <TransitionSeries.Sequence key={`s-${scene.key}`} durationInFrames={plan.items[i].total}>
        <SceneBody scene={scene} lead={plan.items[i].lead} video={video} number={i + 1} />
      </TransitionSeries.Sequence>,
    );
  });
  // Where each change of scene happens, for the light sweep, and which scene is showing for the monitor frame (a scene counts from the
  // middle of the change into it).
  const overlaps: { start: number; length: number }[] = [];
  let at = 0;
  let current = 1;
  plan.items.forEach((item, i) => {
    if (i > 0) {
      overlaps.push({ start: at, length: plan.overlaps[i - 1] });
      if (frame >= at + plan.overlaps[i - 1] / 2) current = i + 1;
    }
    at += item.total - (plan.overlaps[i] ?? 0);
  });
  return (
    <PaletteProvider accent={video.fx.accent} style={video.style?.tokens}>
    <AbsoluteFill>
      {video.fx.backdrop ? <Backdrop kind={video.fx.backdrop} frame={frame} fps={video.fps} width={video.width} height={video.height} /> : null}
      <TransitionSeries>{children}</TransitionSeries>
      <Finish fx={video.fx} frame={frame} width={video.width} height={video.height} overlaps={overlaps} />
      {video.fx.hud ? <Hud title={video.title} frame={frame} totalFrames={plan.frames} scene={current} scenes={video.scenes.length} width={video.width} height={video.height} /> : null}
      {/* every video opens out of black and closes into it, as the pirate intro does */}
      <AbsoluteFill style={{ background: video.style?.tokens.mode === "light" ? video.style.tokens.palette.ink : "#02050a", opacity: Math.max(1 - frame / (0.7 * video.fps), (frame - (plan.frames - 0.8 * video.fps)) / (0.8 * video.fps), 0), pointerEvents: "none" }} />
    </AbsoluteFill>
    </PaletteProvider>
  );
};

