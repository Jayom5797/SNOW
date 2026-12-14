import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, apiFetchBlob } from "../lib/api.js";
import { backend } from "../lib/backend.js";
import { exportKey, exportPhase, exportPlan } from "../lib/exportJob.js";

const JOB_COLUMNS = "id,status,progress,message,error,result,created_at";
const POLL_MS = 2000;

/**
 * Making an MP4 of a tour on the server. It knows whether the newest published version is what is on the editor (`plan`), starts the
 * export (publishing first when needed), follows the job while it draws, and downloads the finished file. The job is remembered per tour
 * on this device, so closing the window or reloading the page does not lose it.
 *
 * status: "loading", "ready" (nothing running), "error"
 */
export default function useVideoExport(tourId) {
  const [state, setState] = useState({ status: "loading", facts: null });
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const loadFacts = useCallback(async () => {
    const [tour, versions, draft] = await Promise.all([
      backend.from("tours").select("title,slug,visibility").eq("id", tourId).maybeSingle(),
      backend.from("tour_versions").select("version,draft_revision").eq("tour_id", tourId).order("version", { ascending: false }).limit(1),
      backend.from("tour_drafts").select("revision").eq("tour_id", tourId).maybeSingle(),
    ]);
    if (tour.error || versions.error || draft.error || !tour.data) return setState({ status: "error", facts: null });
    const latest = versions.data?.[0] ?? null;
    setState({ status: "ready", facts: { title: tour.data.title, visibility: tour.data.visibility, latestVersion: latest?.version ?? null, versionRevision: latest?.draft_revision ?? null, draftRevision: draft.data?.revision ?? null } });
    return undefined;
  }, [tourId]);

  const loadJob = useCallback(async (id) => {
    const answer = await backend.from("jobs").select(JOB_COLUMNS).eq("id", id).maybeSingle();
    if (answer.error || !answer.data) return null;
    return answer.data;
  }, []);

  // Open: the tour's facts, and the job this device started last, if there is one.
  useEffect(() => {
    loadFacts();
    const remembered = window.localStorage.getItem(exportKey(tourId));
    if (!remembered) return;
    loadJob(remembered).then((row) => {
      if (alive.current && row) setJob(row);
      else window.localStorage.removeItem(exportKey(tourId));
    });
  }, [tourId, loadFacts, loadJob]);

  // While the video is being drawn, ask how far it is.
  const phase = exportPhase(job);
  useEffect(() => {
    if (phase !== "working" || !job) return undefined;
    const timer = setInterval(async () => {
      const row = await loadJob(job.id);
      if (alive.current && row) setJob(row);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [phase, job?.id, loadJob]);

  const plan = state.facts ? exportPlan(state.facts) : null;

  const start = useCallback(async () => {
    if (!plan || busy) return { ok: false };
    setBusy(true);
    setMessage("");
    if (plan.needsPublish) {
      const published = await backend.rpc("publish_tour", { p_tour_id: tourId, p_visibility: plan.nextVisibility });
      if (published.error) {
        setBusy(false);
        const text = /no_scenes/.test(String(published.error.message)) ? "Add at least one scene before exporting." : /recording_not_ready|image_not_ready/.test(String(published.error.message)) ? "A scene has a recording or picture that hasn't finished uploading. Wait a moment and try again." : "The video couldn't be published, so it can't be exported yet. Check your connection and try again.";
        setMessage(text);
        return { ok: false };
      }
    }
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "export_video", tourId } });
    setBusy(false);
    if (!answer.ok) {
      setMessage(answer.data?.error ?? "The video couldn't be started. Try again in a moment.");
      await loadFacts();
      return { ok: false };
    }
    window.localStorage.setItem(exportKey(tourId), answer.data.id);
    setJob({ id: answer.data.id, status: "queued", progress: 0, message: "Waiting to start", error: null, result: null });
    await loadFacts();
    return { ok: true };
  }, [plan, busy, tourId, loadFacts]);

  const stop = useCallback(async () => {
    if (!job) return;
    await backend.from("jobs").update({ status: "cancelled" }).eq("id", job.id).in("status", ["queued", "running"]);
    const row = await loadJob(job.id);
    if (row) setJob(row);
  }, [job, loadJob]);

  // Starts again from the dialog after a finished, failed or stopped export.
  const reset = useCallback(() => {
    window.localStorage.removeItem(exportKey(tourId));
    setJob(null);
    setMessage("");
    loadFacts();
  }, [tourId, loadFacts]);

  const download = useCallback(async () => {
    if (!job) return { ok: false };
    const answer = await apiFetch(`/api/exports/${job.id}/url`);
    if (!answer.ok) {
      setMessage(answer.data?.error ?? "The file couldn't be fetched. Try again in a moment.");
      return { ok: false };
    }
    let href = answer.data.url;
    let release = () => {};
    if (!answer.data.direct) {
      const file = await apiFetchBlob(answer.data.url);
      if (!file.ok) {
        setMessage(file.error ?? "The file couldn't be fetched. Try again in a moment.");
        return { ok: false };
      }
      href = URL.createObjectURL(file.blob);
      release = () => setTimeout(() => URL.revokeObjectURL(href), 10000);
    }
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = answer.data.name;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    release();
    return { ok: true, name: answer.data.name };
  }, [job]);

  return { status: state.status, facts: state.facts, plan, job, phase, busy, message, start, stop, reset, download, reload: loadFacts };
}