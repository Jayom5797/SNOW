import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch } from "../../lib/api.js";
import { backend } from "../../lib/backend.js";

const GOAL_MAX = 500;
const STATUS = { running: "Working", succeeded: "Finished", stopped: "Stopped at a limit", failed: "Failed", cancelled: "Cancelled" };
const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

// Starts a Tour Builder run on a repository and lists the recent ones.
export default function AgentPanel({ repositoryId }) {
  const navigate = useNavigate();
  const [goal, setGoal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState(null);

  useEffect(() => {
    let stale = false;
    backend.from("agent_runs").select("id,job_id,goal,status,created_at").eq("repository_id", repositoryId).order("created_at", { ascending: false }).limit(5).then(({ data, error: failed }) => {
      if (!stale) setRecent(failed ? [] : data);
    });
    return () => {
      stale = true;
    };
  }, [repositoryId]);

  async function start(event) {
    event.preventDefault();
    const text = goal.trim();
    if (!text) return;
    setBusy(true);
    setError("");
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", repositoryId, goal: text } });
    setBusy(false);
    if (!answer.ok) return setError(answer.data?.error ?? "The Tour Builder couldn't be started. Try again in a moment.");
    navigate(`/agent-runs/${answer.data.id}`);
  }

  return (
    <section className="agent-panel" aria-labelledby="agent-title" data-testid="agent-panel">
      <h3 id="agent-title">Tour Builder</h3>
      <p className="acct-note">An AI helper reads this import and proposes a diagram with exact code references. It can only read and propose. Nothing is added to your diagrams until you accept it. A run takes a few minutes, and you can start up to 10 a day.</p>
      <form onSubmit={start}>
        <div className="auth-field">
          <label htmlFor="agent-goal">What should the tour explain?</label>
          <textarea id="agent-goal" rows={3} maxLength={GOAL_MAX} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="For example: how an uploaded file becomes a result" disabled={busy} />
          <span className="acct-note">
            {goal.length} of {GOAL_MAX}
          </span>
        </div>
        <button type="submit" className="auth-button auth-button--primary" disabled={busy || !goal.trim()}>
          {busy ? "Starting..." : "Ask the Tour Builder"}
        </button>
      </form>
      {error ? (
        <p className="auth-message auth-message--error" role="alert">
          {error}
        </p>
      ) : null}
      {recent && recent.length > 0 ? (
        <>
          <h4>Recent runs</h4>
          <ul className="agent-recent">
            {recent.map((item) => (
              <li key={item.id}>
                <Link to={`/agent-runs/${item.job_id}`}>{item.goal.length > 80 ? `${item.goal.slice(0, 80)}...` : item.goal}</Link> <span>{STATUS[item.status] ?? item.status}, {when.format(new Date(item.created_at))}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}