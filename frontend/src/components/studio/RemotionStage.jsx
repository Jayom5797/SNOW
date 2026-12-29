import { Player } from "@remotion/player";
import { useEffect, useMemo, useRef, useState } from "react";
import { FPS, HEIGHT, SceneStage, WIDTH, prepareVideo, resolveVideo, sceneTime } from "@snow/video";
import StageOverlay from "./StageOverlay.jsx";

// The editor's stage: the scene as the exported video draws it, by the same Remotion components, with the editor's overlay on top so
// what is shown can be selected, moved, resized and changed. It is the video's SceneStage in Remotion's Player, one frame wide; the
// editor owns the clock and passes the time in the scene as a prop, so the playhead, Play and the timeline all drive this picture.
// The presenter's camera is drawn too (a live picture that follows the playhead, in the same frame the export uses) and can be dragged.
// Not drawn here: the pointer and pen, which only the video and the player show.
const Stage = ({ stage }) => <SceneStage stage={stage} />;
const SCENE_CARD_MS = 3000;
const NO_SEGMENTS = [];

export default function RemotionStage({ scene, diagram, urls, segments = NO_SEGMENTS, look, sceneNumber, ms, playing, interactive, selected, onSelect, onMoveLayer, onResizeLayer, onMoveNode, onAddNode, face = null, faceLayout = null, onFace = null, disabled }) {
  const root = useRef(null);
  // The scene in the video package's own input form. The diagram and the layers are already in that shape.
  const input = useMemo(
    () => ({
      key: scene.key,
      title: scene.title ?? "",
      diagram: diagram ?? null,
      highlights: scene.highlights ?? [],
      layers: scene.layers ?? [],
      camera: scene.camera ?? null,
      trim: scene.trim ?? null,
      cuts: scene.cuts ?? null,
      durationMs: scene.duration_ms ?? SCENE_CARD_MS,
      recordingMs: scene.recording?.duration_ms ?? null,
      voiceUrl: null,
      segments,
      code: scene.code ?? null,
    }),
    [scene, diagram, segments],
  );
  const pictures = useMemo(() => Object.fromEntries([...(urls ?? [])].filter(([, value]) => value.status === "ready").map(([id, value]) => [id, value.url])), [urls]);
  const base = useMemo(
    () => resolveVideo({ title: look.title, style: look.style, transition: { type: "cut", ms: 0 }, captionStyle: look.captionStyle ?? "plain", fx: look.fx ?? {}, pictures, scenes: [input] }, { fps: FPS }),
    [look.title, look.style, look.captionStyle, look.fx, pictures, input],
  );
  // Code colours take a moment to work out, so a scene with code keeps showing its last picture until the new one is ready.
  const hasCode = Boolean(input.code?.length);
  const [prepared, setPrepared] = useState(null);
  useEffect(() => {
    if (!hasCode) return undefined;
    let stale = false;
    prepareVideo(base).then((video) => !stale && setPrepared(video));
    return () => {
      stale = true;
    };
  }, [base, hasCode]);
  const shown = hasCode ? (prepared ?? base) : base;

  // The playhead is a time in the recording; the video plays the scene with the trim and the cuts taken out.
  const recordingMs = ms ?? 0;
  const sceneMs = scene.recording?.duration_ms ? sceneTime(input, recordingMs) : recordingMs;
  const settled = interactive && recordingMs <= 150;
  const stage = useMemo(
    () => ({ scene: shown.scenes[0], ms: sceneMs, editing: interactive, settled, pictures: shown.pictures, captionStyle: shown.captionStyle, fx: shown.fx, style: shown.style, title: look.title ?? "", sceneNumber, sceneCount: look.sceneCount, face: face && faceLayout ? { layout: faceLayout, node: face } : null }),
    [shown, sceneMs, interactive, settled, look.title, sceneNumber, look.sceneCount, face, faceLayout],
  );
  if (!shown.scenes[0]) return <p className="stage__empty" role="status">This scene has nothing to show yet.</p>;
  return (
    <div className="monitor" data-testid="remotion-stage" data-playing={playing ? "true" : "false"}>
      <div className="monitor__screen rstage">
        <div className="rstage__player" ref={root}>
          <Player
            component={Stage}
            inputProps={{ stage }}
            durationInFrames={1}
            fps={FPS}
            compositionWidth={WIDTH}
            compositionHeight={HEIGHT}
            controls={false}
            numberOfSharedAudioTags={0}
            acknowledgeRemotionLicense
            style={{ width: "100%", height: "100%" }}
          />
        </div>
        {interactive ? (
          <StageOverlay rootRef={root} version={stage} scene={scene} diagram={diagram} faceLayout={faceLayout} onFace={onFace} selected={selected} onSelect={onSelect} onMoveLayer={onMoveLayer} onResizeLayer={onResizeLayer} onMoveNode={onMoveNode} onAddNode={onAddNode} disabled={disabled} />
        ) : null}
      </div>
    </div>
  );
}
