import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { presenterFor } from "../../../shared/tour-schema.js";
import { sanitizeAnnotations } from "../lib/annotations.js";
import { backend } from "../lib/backend.js";
import { transitionOf } from "../lib/transitions.js";
import { playableRecording } from "../lib/recordings.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Everything the player needs for the owner's own tour (the draft): the scenes, each scene's
// diagram, each recording's transcript, and the recordings themselves, loaded one scene at a
// time as they are shown. Published tours will feed the same player from a published version.
//
// status: "loading", "ready", "missing", "error"
export default function useTourPlayback(tourId) {
  const [state, setState] = useState({ status: "loading", title: "", content: null, diagrams: new Map(), transcripts: new Map(), annotations: new Map(), files: new Map() });
  const [media, setMedia] = useState({});
  const requested = useRef(new Set());
  const releases = useRef([]);

  useEffect(() => {
    let stale = false;
    (async () => {
      if (!UUID.test(tourId)) return setState((s) => ({ ...s, status: "missing" }));
      setState((s) => ({ ...s, status: "loading" }));
      const tour = await backend.from("tours").select("id,title").eq("id", tourId).maybeSingle();
      if (tour.error) return !stale && setState((s) => ({ ...s, status: "error" }));
      if (!tour.data) return !stale && setState((s) => ({ ...s, status: "missing" }));
      const draft = await backend.from("tour_drafts").select("content").eq("tour_id", tourId).maybeSingle();
      if (draft.error || !draft.data) return !stale && setState((s) => ({ ...s, status: "error" }));
      const scenes = draft.data.content.scenes ?? [];
      const diagramIds = [...new Set(scenes.map((scene) => scene.diagram_id).filter(Boolean))];
      const recordingIds = [...new Set(scenes.map((scene) => scene.recording?.id).filter(Boolean))];
      const [diagrams, transcripts, annotations] = await Promise.all([
        diagramIds.length ? backend.from("diagrams").select("id,snapshot_id,content").in("id", diagramIds) : { data: [], error: null },
        recordingIds.length ? backend.from("transcripts").select("recording_id,segments").in("recording_id", recordingIds) : { data: [], error: null },
        recordingIds.length ? backend.from("recording_annotations").select("recording_id,data").in("recording_id", recordingIds) : { data: [], error: null },
      ]);
      if (stale) return;
      if (diagrams.error || transcripts.error || annotations.error) return setState((s) => ({ ...s, status: "error" }));
      // The files the diagrams point at, so the code inspector knows each file's language and length.
      const snapshotIds = [...new Set(diagrams.data.map((row) => row.snapshot_id))];
      const paths = [...new Set(diagrams.data.flatMap((row) => row.content.nodes.flatMap((node) => node.references.map((reference) => reference.path))))];
      const fileRows = snapshotIds.length && paths.length ? await backend.from("snapshot_files").select("snapshot_id,path,language,support_level,size_bytes,line_count").in("snapshot_id", snapshotIds).in("path", paths).limit(1000) : { data: [], error: null };
      if (stale) return;
      if (fileRows.error) return setState((s) => ({ ...s, status: "error" }));
      setState({
        status: "ready",
        title: tour.data.title,
        content: draft.data.content,
        diagrams: new Map(diagrams.data.map((row) => [row.id, { content: row.content, snapshotId: row.snapshot_id }])),
        files: new Map(fileRows.data.map((row) => [`${row.snapshot_id}:${row.path}`, row])),
        transcripts: new Map(transcripts.data.map((row) => [row.recording_id, row.segments])),
        annotations: new Map(annotations.data.map((row) => [row.recording_id, sanitizeAnnotations(row.data)])),
      });
    })();
    return () => {
      stale = true;
    };
  }, [tourId]);

  // Free the in-memory recording addresses when the page is left.
  useEffect(
    () => () => {
      releases.current.forEach((release) => release());
    },
    [],
  );

  const loadMedia = useCallback(
    async (index) => {
      const scene = state.content?.scenes[index];
      const recording = scene?.recording;
      if (!recording || requested.current.has(recording.id)) return;
      requested.current.add(recording.id);
      setMedia((current) => ({ ...current, [recording.id]: { status: "loading" } }));
      const result = await playableRecording(recording.id);
      if (!result.ok) {
        requested.current.delete(recording.id);
        setMedia((current) => ({ ...current, [recording.id]: { status: "error", message: result.message } }));
        return;
      }
      releases.current.push(result.release);
      setMedia((current) => ({ ...current, [recording.id]: { status: "ready", url: result.url, kind: result.kind, durationMs: recording.duration_ms ?? 0 } }));
    },
    [state.content],
  );

  // The whole video is made ready at once: every scene's narration is looked up as soon as the tour opens, so no scene waits for its
  // turn and the scenes play as one video. (A scene that was already asked for is not asked again.)
  useEffect(() => {
    (state.content?.scenes ?? []).forEach((_, index) => loadMedia(index));
  }, [loadMedia, state.content]);
  const scenes = useMemo(() => {
    if (!state.content) return [];
    return state.content.scenes.map((scene) => ({
      key: scene.key,
      title: scene.title,
      diagram: scene.diagram_id ? (state.diagrams.get(scene.diagram_id)?.content ?? null) : null,
      snapshotId: scene.diagram_id ? (state.diagrams.get(scene.diagram_id)?.snapshotId ?? null) : null,
      layout: presenterFor(state.content, scene),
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
      segments: scene.recording ? (state.transcripts.get(scene.recording.id) ?? []) : [],
      annotations: scene.recording ? (state.annotations.get(scene.recording.id) ?? []) : [],
      media: scene.recording ? (media[scene.recording.id] ?? { status: "loading" }) : { status: "none" },
    }));
  }, [state, media]);

  const transition = useMemo(() => transitionOf(state.content), [state.content]);
  return { status: state.status, title: state.title, scenes, files: state.files, transition, captionStyle: state.content?.caption_style ?? "plain", style: state.content?.style, loadMedia };
}
