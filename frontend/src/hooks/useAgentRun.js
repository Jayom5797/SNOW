import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "../lib/backend.js";

const POLL_MS = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const JOB_COLUMNS = "id,status,progress,message,error,created_at";
const isActive = (job) => job && ["queued", "running"].includes(job.status);

// Follows one agent run by its job id: the job (queued, running, done), the run the worker
// records once it starts, what the agent did (steps) and what it proposed (suggestions).
// status: "loading", "ready", "missing", "error"
export default function useAgentRun(jobId) {
  const [state, setState] = useState({ status: "loading", job: null, run: null, steps: [], suggestions: [] });
  const stopped = useRef(false);

  const refresh = useCallback(async () => {
    if (!UUID.test(jobId)) return setState((s) => ({ ...s, status: "missing" }));
    const job = await backend.from("jobs").select(JOB_COLUMNS).eq("id", jobId).maybeSingle();
    if (stopped.current) return null;
    if (job.error) return setState((s) => ({ ...s, status: s.job ? s.status : "error" })), null;
    if (!job.data) return setState((s) => ({ ...s, status: "missing" })), null;
    const run = await backend.from("agent_runs").select("id,agent,goal,model,status,stop_reason,step_count,input_tokens,output_tokens,cost_estimate,summary,error,repository_id,snapshot_id,created_at,finished_at,repository:repositories!repository_id(github_owner,github_name)").eq("job_id", jobId).maybeSingle();
    if (stopped.current) return null;
    let steps = [];
    let suggestions = [];
    if (run.data) {
      const [stepRows, suggestionRows] = await Promise.all([
        backend.from("agent_steps").select("id,step_no,kind,tool,input,output,is_error,latency_ms").eq("run_id", run.data.id).order("id").limit(200),
        backend.from("agent_suggestions").select("id,target,title,proposal,status,created_at").eq("run_id", run.data.id).order("created_at"),
      ]);
      if (stopped.current) return null;
      steps = stepRows.data ?? [];
      suggestions = suggestionRows.data ?? [];
    }
    setState({ status: "ready", job: job.data, run: run.data ?? null, steps, suggestions });
    return job.data;
  }, [jobId]);

  useEffect(() => {
    stopped.current = false;
    let timer = null;
    const loop = async () => {
      const job = await refresh();
      if (stopped.current) return;
      // Keep polling while the job runs. One more look after it ends picks up the final rows.
      if (!job || isActive(job)) timer = setTimeout(loop, POLL_MS);
    };
    loop();
    return () => {
      stopped.current = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  const cancel = useCallback(async () => {
    const result = await backend.from("jobs").update({ status: "cancelled" }).eq("id", jobId).in("status", ["queued", "running"]).select("id");
    await refresh();
    return !result.error;
  }, [jobId, refresh]);

  // Decides one suggestion. Only the status changes; the proposal is never edited.
  const decide = useCallback(async (suggestionId, status) => {
    const result = await backend.from("agent_suggestions").update({ status }).eq("id", suggestionId).eq("status", "pending").select("id,status").maybeSingle();
    if (result.error || !result.data) return false;
    setState((s) => ({ ...s, suggestions: s.suggestions.map((item) => (item.id === suggestionId ? { ...item, status } : item)) }));
    return true;
  }, []);

  return { ...state, cancel, decide, reload: refresh };
}