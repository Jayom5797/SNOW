import { lazy, Suspense, useMemo } from "react";
import useLayerImages from "../../hooks/useLayerImages.js";
import { imageAssets } from "../../lib/layers.js";
import { playableRecording } from "../../lib/recordings.js";

const RemotionView = lazy(() => import("./RemotionView.jsx"));

/**
 * The video as the export will draw it (Remotion's Player over the same components). It takes the scenes the playback hooks make and
 * turns them into the video package's input. The presenter's camera picture and the pointer and pen are drawn too. Not drawn here:
 * the interactive code inspector, which only the classic player has.
 */
export default function VideoPreview({ title, scenes, transition, captionStyle, startKey = null, autoPlay = false, resolveImage = playableRecording }) {
  const assets = useMemo(() => [...new Set(scenes.flatMap((scene) => imageAssets(scene)))], [scenes]);
  const pictures = useLayerImages(assets, resolveImage);
  const waiting = scenes.some((scene) => scene.media?.status === "loading") || assets.some((id) => !pictures.has(id));
  const input = useMemo(
    () => ({
      title,
      transition: transition ?? { type: "cut", ms: 500 },
      captionStyle: captionStyle ?? "plain",
      pictures: Object.fromEntries([...pictures].filter(([, value]) => value.status === "ready").map(([id, value]) => [id, value.url])),
      scenes: scenes.map((scene) => ({
        key: scene.key,
        title: scene.title,
        diagram: scene.diagram ?? null,
        highlights: scene.highlights ?? [],
        layers: scene.layers ?? [],
        camera: scene.camera ?? null,
        trim: scene.trim ?? null,
        cuts: scene.cuts ?? null,
        durationMs: scene.durationMs ?? null,
        recordingMs: scene.media?.status === "ready" ? (scene.media.durationMs || scene.recordingMs || null) : null,
        voiceUrl: scene.media?.status === "ready" ? scene.media.url : null,
        segments: scene.segments ?? [],
        face: scene.media?.status === "ready" && scene.media.kind === "video" ? (scene.layout ?? null) : null,
        annotations: scene.annotations ?? [],
        code: scene.code ?? null,
      })),
    }),
    [title, scenes, transition, captionStyle, pictures],
  );
  if (waiting) return <p role="status">Loading the narration and pictures...</p>;
  return (
    <div data-testid="video-preview">
      <Suspense fallback={<p role="status">Loading the video player...</p>}>
        <RemotionView input={input} startIndex={Math.max(0, scenes.findIndex((scene) => scene.key === startKey))} autoPlay={autoPlay} />
      </Suspense>
    </div>
  );
}
