import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { presenterFor } from "../../../shared/tour-schema.js";
import { sanitizeAnnotations } from "../lib/annotations.js";
import { backend } from "../lib/backend.js";
import { transitionOf } from "../lib/transitions.js";
import { publicPlayableRecording } from "../lib/recordings.js";

const SLUG = /^[0-9a-f]{12}$/;

// A published tour for anyone, signed in or not: the newest version of the tour with this slug,
// if it is unlisted or public. Everything the player needs is inside the version (diagrams,
// transcripts, facts about recordings and code files), so no other table is read. The
// recordings and the code load through the public routes, one scene at a time.
//
// status: "loading", "ready", "missing" (private, unknown or unpublished, deliberately alike), "error"
export default function usePublishedTour(slug) {
  const [state, setState] = useState({ status: "loading", published: null });
  const [media, setMedia] = useState({});
  const requested = useRef(new Set());
  const releases = useRef([]);

  useEffect(() => {
    let stale = false;
    (async () => {
      if (!SLUG.test(slug) || !backend) return setState({ status: "missing", published: null });
      setState({ status: "loading", published: null });
      const { data, error } = await backend.rpc("get_published_tour", { p_slug: slug });
      if (stale) return;
      if (error) setState({ status: "error", published: null });
      else setState(data ? { status: "ready", published: data } : { status: "missing", published: null });
    })();
    return () => {
      stale = true;
    };
  }, [slug]);

  useEffect(
    () => () => {
      releases.current.forEach((release) => release());
    },
    [],
  );

  const loadMedia = useCallback(
    async (index) => {
      const recording = state.published?.content.tour.scenes[index]?.recording;
      if (!recording || requested.current.has(recording.id)) return;
      requested.current.add(recording.id);
      setMedia((current) => ({ ...current, [recording.id]: { status: "loading" } }));
      const result = await publicPlayableRecording(slug, recording.id);
      if (!result.ok) {
        requested.current.delete(recording.id);
        setMedia((current) => ({ ...current, [recording.id]: { status: "error", message: result.message } }));
        return;
      }
      releases.current.push(result.release);
      const facts = state.published.content.recordings[recording.id];
      setMedia((current) => ({ ...current, [recording.id]: { status: "ready", url: result.url, kind: result.kind, durationMs: facts?.duration_ms ?? recording.duration_ms ?? 0 } }));
    },
    [state.published, slug],
  );

  // The whole video is made ready at once: every scene's narration is looked up as soon as the page opens, so no scene waits for its
  // turn and the scenes play as one video.
  useEffect(() => {
    (state.published?.content.tour.scenes ?? []).forEach((_, index) => loadMedia(index));
  }, [loadMedia, state.published]);
  const built = useMemo(() => {
    const content = state.published?.content;
    if (!content) return { scenes: [], files: new Map(), transition: transitionOf(null), captionStyle: "plain" };
    const scenes = content.tour.scenes.map((scene) => {
      const diagram = scene.diagram_id ? content.diagrams[scene.diagram_id] : null;
      return {
        key: scene.key,
        title: scene.title,
        diagram: diagram?.content ?? null,
        snapshotId: diagram?.snapshot_id ?? null,
        layout: presenterFor(content.tour, scene),
        highlights: scene.highlights ?? [],
        trim: scene.trim ?? null,
        cuts: scene.cuts ?? null,
        layers: scene.layers ?? [],
        camera: scene.camera ?? null,
        code: scene.code ?? null,
      composition: scene.composition ?? null,
        durationMs: scene.recording && !scene.composition ? null : (scene.duration_ms ?? null),
        recordingMs: scene.recording?.duration_ms ?? null,
      voice: scene.voice ?? null,
        segments: scene.recording ? (content.transcripts[scene.recording.id] ?? []) : [],
        annotations: scene.recording ? sanitizeAnnotations(content.annotations?.[scene.recording.id]) : [],
        media: scene.recording ? (media[scene.recording.id] ?? { status: "loading" }) : { status: "none" },
      };
    });
    const files = new Map(Object.entries(content.files ?? {}).map(([key, facts]) => [key, { ...facts, path: key.slice(key.indexOf(":") + 1) }]));
    return { scenes, files, transition: transitionOf(content.tour), captionStyle: content.tour.caption_style ?? "plain", style: content.tour.style, story: content.tour.story ?? null };
  }, [state.published, media]);

  return { status: state.status, published: state.published, scenes: built.scenes, files: built.files, transition: built.transition, captionStyle: built.captionStyle, story: built.story ?? null, loadMedia };
}
