import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checkBeforePublishing } from "../../../shared/publish-checks.js";
import { apiFetch, publicFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";

const MAX_FILES_READ = 25;

const PUBLISH_ERRORS = {
  no_scenes: "Add at least one scene before publishing.",
  diagram_missing: "A scene points at a diagram that no longer exists. Choose another diagram for it.",
  recording_not_ready: "A scene has a recording that is missing or hasn't finished uploading.",
  image_not_ready: "A scene has a picture that is missing or hasn't finished uploading.",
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
  // The video file the share link plays (made by the exporter when a version is published). idle, working, ready or failed.
  const [video, setVideo] = useState({ phase: "idle", progress: 0, message: "" });
  const poll = useRef(null);
  useEffect(() => () => clearInterval(poll.current), []);

  const scenes = content?.scenes ?? [];
  const diagramIds = useMemo(() => [...new Set(scenes.map((scene) => scene.diagram_id).filter(Boolean))].sort(), [scenes]);
  const recordingIds = useMemo(() => [...new Set(scenes.map((scene) => scene.recording?.id).filter(Boolean))].sort(), [scenes]);
  const assetIds = useMemo(() => [...new Set(scenes.flatMap((scene) => (scene.layers ?? []).filter((layer) => layer.kind === "image").map((layer) => layer.asset)))].sort(), [scenes]);
  const dependencyKey = `${diagramIds.join(",")}|${recordingIds.join(",")}|${assetIds.join(",")}`;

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
      recordingIds.length || assetIds.length ? backend.from("recordings").select("id,status").in("id", [...recordingIds, ...assetIds]) : { data: [], error: null },
      recordingIds.length ? backend.from("transcripts").select("recording_id").in("recording_id", recordingIds) : { data: [], error: null },
    ]);
    if (diagrams.error || recordings.error || transcripts.error) {
      setState((current) => ({ ...current, status: "error" }));
      return;
    }
    const snapshotIds = [...new Set(diagrams.data.map((row) => row.snapshot_id))];
    const paths = [...new Set(diagrams.data.flatMap((row) => row.content.nodes.flatMap((node) => node.references.map((reference) => reference.path))))];
    const files = snapshotIds.length && paths.length ? await backend.from("snapshot_files").select("id,snapshot_id,path,language,line_count").in("snapshot_id", snapshotIds).in("path", paths).limit(1000) : { data: [], error: null };
    if (files.error) {
      setState((current) => ({ ...current, status: "error" }));
      return;
    }
    // Are the lines the right ones? Compare each reference with the symbols of its file and with
    // the lines themselves. If any of this can't be loaded, those extra checks are skipped: they
    // only ever produce warnings.
    const keyOf = (row) => `${row.snapshot_id}:${row.path}`;
    const keyByFileId = new Map(files.data.map((row) => [row.id, keyOf(row)]));
    const symbols = new Map();
    if (files.data.length) {
      const symbolRows = await backend.from("symbols").select("file_id,qualified_name,start_line,end_line").in("file_id", files.data.map((row) => row.id)).limit(5000);
      for (const row of symbolRows.error ? [] : symbolRows.data) {
        const key = keyByFileId.get(row.file_id);
        if (key) symbols.set(key, [...(symbols.get(key) ?? []), row]);
      }
    }
    const lines = new Map();
    const readable = files.data.filter((row) => row.language !== "image" && row.line_count > 0).slice(0, MAX_FILES_READ);
    for (let start = 0; start < readable.length; start += 5) {
      await Promise.all(
        readable.slice(start, start + 5).map(async (row) => {
          const answer = await apiFetch(`/api/snapshots/${row.snapshot_id}/file?path=${encodeURIComponent(row.path)}`);
          if (answer.ok && typeof answer.data?.content === "string") lines.set(keyOf(row), answer.data.content.split("\n"));
        }),
      );
    }
    // Is there already a video for the newest version? (A visitor asks the same question, so this is exactly what the link will do.)
    const newest = versions.data?.[0]?.version ?? null;
    if (newest && tour.data.visibility !== "private") {
      const made = await publicFetch(`/api/public/tours/${tour.data.slug}/video`);
      if (made.ok && made.data?.version === newest) setVideo((current) => (current.phase === "working" ? current : { phase: "ready", progress: 100, message: "" }));
      else setVideo((current) => (current.phase === "working" || current.phase === "failed" ? current : { phase: "idle", progress: 0, message: "" }));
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
        symbols,
        lines,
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

  // Follows the job that draws the video, until it ends.
  const watchJob = useCallback(
    (jobId) => {
      clearInterval(poll.current);
      poll.current = setInterval(async () => {
        const row = await backend.from("jobs").select("status,progress,message,error").eq("id", jobId).maybeSingle();
        if (row.error || !row.data) return;
        if (row.data.status === "succeeded") {
          clearInterval(poll.current);
          setVideo({ phase: "ready", progress: 100, message: "" });
        } else if (row.data.status === "failed" || row.data.status === "cancelled") {
          clearInterval(poll.current);
          setVideo({ phase: "failed", progress: 0, message: row.data.error ?? "The video wasn't made." });
        } else setVideo({ phase: "working", progress: row.data.progress ?? 0, message: row.data.message ?? "" });
      }, 3000);
    },
    [],
  );
  // Asks the exporter for the video the share link plays. The link works without it (viewers get the live player), so a refusal is only reported.
  const makeVideo = useCallback(async () => {
    setVideo({ phase: "working", progress: 0, message: "Waiting to start" });
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "export_video", tourId, publish: true } });
    if (!answer.ok) {
      setVideo({ phase: "failed", progress: 0, message: answer.data?.error ?? "The video couldn't be started. Try again in a moment." });
      return;
    }
    watchJob(answer.data.id);
  }, [tourId, watchJob]);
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
      // The end-to-end tests switch this off: they publish for a user they delete a moment later.
      if (window.localStorage.getItem("snow.noLinkVideo") !== "1") makeVideo();
      return { ok: true, version: data.version };
    },
    [tourId, load, makeVideo],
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

  return { ...state, checks, busy, message, video, makeVideo, publish, makePrivate, reload: load };
}
