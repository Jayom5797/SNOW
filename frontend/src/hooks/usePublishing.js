import { useCallback, useEffect, useMemo, useState } from "react";
import { checkBeforePublishing } from "../../../shared/publish-checks.js";
import { backend } from "../lib/backend.js";

const PUBLISH_ERRORS = {
  no_scenes: "Add at least one scene before publishing.",
  diagram_missing: "A scene points at a diagram that no longer exists. Choose another diagram for it.",
  recording_not_ready: "A scene has a recording that is missing or hasn't finished uploading.",
  tour_too_large: "This tour is too large to publish. Remove some scenes or diagrams.",
  tour_not_found: "That tour wasn't found.",
  bad_visibility: "Choose who can watch the tour.",
};

// Everything the publish panel needs: whether the tour is published and to whom, its versions,
// and the checks that run before publishing. The checks read the same things a viewer will need
// (diagrams, recordings, transcripts, the code files the diagrams point at).
//
// status: "loading", "ready", "error"
export default function usePublishing(tourId, content, pinnedSnapshotId) {
  const [state, setState] = useState({ status: "loading", tour: null, versions: [], revision: null, external: null });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ kind: "info", text: "" });

  const scenes = content?.scenes ?? [];
  const diagramIds = useMemo(() => [...new Set(scenes.map((scene) => scene.diagram_id).filter(Boolean))].sort(), [scenes]);
  const recordingIds = useMemo(() => [...new Set(scenes.map((scene) => scene.recording?.id).filter(Boolean))].sort(), [scenes]);
  const dependencyKey = `${diagramIds.join(",")}|${recordingIds.join(",")}`;

  const load = useCallback(async () => {
    const [tour, versions, draft] = await Promise.all([
      backend.from("tours").select("slug,visibility").eq("id", tourId).maybeSingle(),
      backend.from("tour_versions").select("version,created_at,draft_revision").eq("tour_id", tourId).order("version", { ascending: false }),
      backend.from("tour_drafts").select("revision").eq("tour_id", tourId).maybeSingle(),
    ]);
    if (tour.error || versions.error || draft.error || !tour.data) {
      setState((current) => ({ ...current, status: "error" }));
      return;
    }
    const [diagrams, recordings, transcripts] = await Promise.all([
      diagramIds.length ? backend.from("diagrams").select("id,name,snapshot_id,revision,content").in("id", diagramIds) : { data: [], error: null },
      recordingIds.length ? backend.from("recordings").select("id,status").in("id", recordingIds) : { data: [], error: null },
      recordingIds.length ? backend.from("transcripts").select("recording_id").in("recording_id", recordingIds) : { data: [], error: null },
    ]);
    if (diagrams.error || recordings.error || transcripts.error) {
      setState((current) => ({ ...current, status: "error" }));
      return;
    }
    const snapshotIds = [...new Set(diagrams.data.map((row) => row.snapshot_id))];
    const paths = [...new Set(diagrams.data.flatMap((row) => row.content.nodes.flatMap((node) => node.references.map((reference) => reference.path))))];
    const files = snapshotIds.length && paths.length ? await backend.from("snapshot_files").select("snapshot_id,path,language,line_count").in("snapshot_id", snapshotIds).in("path", paths).limit(1000) : { data: [], error: null };
    if (files.error) {
      setState((current) => ({ ...current, status: "error" }));
      return;
    }
    setState({
      status: "ready",
      tour: tour.data,
      versions: versions.data,
      revision: draft.data?.revision ?? null,
      external: {
        diagrams: new Map(diagrams.data.map((row) => [row.id, row])),
        recordings: new Map(recordings.data.map((row) => [row.id, row])),
        transcripts: new Set(transcripts.data.map((row) => row.recording_id)),
        files: new Map(files.data.map((row) => [`${row.snapshot_id}:${row.path}`, row])),
      },
    });
  }, [tourId, dependencyKey]);

  useEffect(() => {
    load();
  }, [load]);

  const checks = useMemo(() => {
    if (!state.external) return { errors: [], warnings: [] };
    return checkBeforePublishing({ content, pinnedSnapshotId, ...state.external });
  }, [content, pinnedSnapshotId, state.external]);

  const publish = useCallback(
    async (visibility) => {
      setBusy(true);
      setMessage({ kind: "info", text: "" });
      const { data, error } = await backend.rpc("publish_tour", { p_tour_id: tourId, p_visibility: visibility });
      setBusy(false);
      if (error) {
        const known = Object.keys(PUBLISH_ERRORS).find((code) => String(error.message).includes(code));
        setMessage({ kind: "error", text: known ? PUBLISH_ERRORS[known] : "The tour couldn't be published. Check your connection and try again." });
        return { ok: false };
      }
      setMessage({ kind: "info", text: `Published version ${data.version}.` });
      await load();
      return { ok: true, version: data.version };
    },
    [tourId, load],
  );

  const makePrivate = useCallback(async () => {
    setBusy(true);
    const { error } = await backend.from("tours").update({ visibility: "private" }).eq("id", tourId);
    setBusy(false);
    if (error) {
      setMessage({ kind: "error", text: "The tour couldn't be made private. Try again." });
      return;
    }
    setMessage({ kind: "info", text: "The tour is private again. Its link no longer works." });
    await load();
  }, [tourId, load]);

  return { ...state, checks, busy, message, publish, makePrivate, reload: load };
}
