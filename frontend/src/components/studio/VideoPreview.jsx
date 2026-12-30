import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { decodeDesigned } from "@snow/video";
import { pictureAsDataUrl } from "../../lib/sceneSandbox.js";
import useLayerImages from "../../hooks/useLayerImages.js";
import { imageAssets } from "../../lib/layers.js";
import { playableRecording } from "../../lib/recordings.js";

const RemotionView = lazy(() => import("./RemotionView.jsx"));

/**
 * The video as the export will draw it (Remotion's Player over the same components). It takes the scenes the playback hooks make and
 * turns them into the video package's input. The presenter's camera picture and the pointer and pen are drawn too. Not drawn here:
 * the interactive code inspector, which only the classic player has.
 */
export default function VideoPreview({ title, scenes, transition, captionStyle, style = null, startKey = null, autoPlay = false, posterSeconds = null, resolveImage = playableRecording }) {
  // A scene written as code (a designed scene) is drawn by its own code in a sandboxed frame, here as in the export. Its pictures reach the
  // frame as data addresses, because the frame has no network and no way to fetch the site's files.
  const designed = useMemo(() => scenes.map((scene) => (scene.composition ? decodeDesigned(scene.composition) : null)), [scenes]);
  const designedAssets = useMemo(() => [...new Set(designed.flatMap((item) => Object.values(item?.pictures ?? {}).map((picture) => picture.asset)))], [designed]);
  const assets = useMemo(() => [...new Set([...scenes.flatMap((scene) => imageAssets(scene)), ...designedAssets])], [scenes, designedAssets]);
  const pictures = useLayerImages(assets, resolveImage);
  const [designedPictures, setDesignedPictures] = useState(null);
  useEffect(() => {
    let stale = false;
    const ready = designedAssets.filter((id) => pictures.get(id)?.status === "ready");
    if (ready.length < designedAssets.length) return undefined;
    Promise.all(ready.map(async (id) => [id, await pictureAsDataUrl(pictures.get(id).url)])).then((pairs) => !stale && setDesignedPictures(Object.fromEntries(pairs.filter(([, url]) => url))));
    return () => {
      stale = true;
    };
  }, [designedAssets, pictures]);
  const waiting = scenes.some((scene) => scene.media?.status === "loading") || assets.some((id) => !pictures.has(id)) || (designedAssets.length > 0 && !designedPictures);
  const input = useMemo(
    () => ({
      title,
      transition: transition ?? { type: "cut", ms: 500 },
      captionStyle: captionStyle ?? "plain",
      style,
      pictures: Object.fromEntries([...pictures].filter(([, value]) => value.status === "ready").map(([id, value]) => [id, value.url])),
      designedPictures: designedPictures ?? {},
      scenes: scenes.map((scene, index) => ({
        composition: designed[index] ?? null,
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
    [title, scenes, transition, captionStyle, style, pictures, designed, designedPictures],
  );
  if (waiting) return <p role="status">Loading the narration and pictures...</p>;
  return (
    <div data-testid="video-preview">
      <Suspense fallback={<p role="status">Loading the video player...</p>}>
        <RemotionView input={input} startIndex={Math.max(0, scenes.findIndex((scene) => scene.key === startKey))} autoPlay={autoPlay} posterSeconds={posterSeconds} />
      </Suspense>
    </div>
  );
}
