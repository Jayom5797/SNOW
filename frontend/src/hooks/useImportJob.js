import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";

const POLL_MS = 2000;
const RECENT_MS = 30 * 60 * 1000;
const COLUMNS = "id,status,progress,message,error,result,input,created_at,started_at";
const isFinished = (job) => ["succeeded", "failed", "cancelled"].includes(job.status);

// Tracks one import from "Import" to its end.
// phase: "loading" (looking for a recent job), "idle", "starting", "active", "done"
export default function useImportJob({ onSucceeded } = {}) {
  const [state, setState] = useState({ phase: "loading", job: null, error: "" });
  const succeededFor = useRef(null);
  const onSucceededRef = useRef(onSucceeded);
  onSucceededRef.current = onSucceeded;

  // Pick up an import that was started before this page loaded.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await backend
        .from("jobs")
        .select(COLUMNS)
        .eq("type", "import_repo")
        .gte("created_at", new Date(Date.now() - RECENT_MS).toISOString())
        .order("created_at", { ascending: false })
        .limit(1);
      if (cancelled) return;
      const job = error ? null : data?.[0];
      if (!job) setState({ phase: "idle", job: null, error: "" });
      else setState({ phase: isFinished(job) ? "done" : "active", job, error: "" });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll while a job is running.
  const activeId = state.phase === "active" ? state.job?.id : null;
  useEffect(() => {
    if (!activeId) return undefined;
    let stopped = false;
    let failures = 0;
    const tick = async () => {
      const { data, error } = await backend.from("jobs").select(COLUMNS).eq("id", activeId).maybeSingle();
      if (stopped) return;
      if (error || !data) {
        failures += 1;
        if (failures >= 4) setState({ phase: "idle", job: null, error: "Lost track of the import. Check your connection, then reload the page." });
        return;
      }
      failures = 0;
      setState({ phase: isFinished(data) ? "done" : "active", job: data, error: "" });
    };
    const timer = setInterval(tick, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [activeId]);

  // Tell the page once, when a job it watched succeeds.
  useEffect(() => {
    const job = state.job;
    if (state.phase === "done" && job?.status === "succeeded" && succeededFor.current !== job.id) {
      succeededFor.current = job.id;
      onSucceededRef.current?.(job);
    }
  }, [state]);

  const start = useCallback(async (url) => {
    setState({ phase: "starting", job: null, error: "" });
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "import_repo", url } });
    if (!answer.ok) {
      setState({ phase: "idle", job: null, error: answer.data?.error ?? "The import couldn't be started. Try again." });
      return;
    }
    const { data } = await backend.from("jobs").select(COLUMNS).eq("id", answer.data.id).maybeSingle();
    setState({ phase: "active", job: data ?? { id: answer.data.id, status: "queued", progress: 0, message: "Waiting to start" }, error: "" });
  }, []);

  const cancel = useCallback(async () => {
    const id = state.job?.id;
    if (!id) return;
    await backend.from("jobs").update({ status: "cancelled" }).eq("id", id);
    const { data } = await backend.from("jobs").select(COLUMNS).eq("id", id).maybeSingle();
    if (data) setState({ phase: isFinished(data) ? "done" : "active", job: data, error: "" });
  }, [state.job?.id]);

  const dismiss = useCallback(() => setState({ phase: "idle", job: null, error: "" }), []);

  return { ...state, start, cancel, dismiss };
}
