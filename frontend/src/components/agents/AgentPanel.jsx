import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch } from "../../lib/api.js";
import { backend } from "../../lib/backend.js";

const GOAL_MAX = 500;
const BRIEF_MAX = 800;
const STATUS = { running: "Working", succeeded: "Finished", stopped: "Stopped at a limit", failed: "Failed", cancelled: "Cancelled" };
const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

// Starts a Tour Builder run on a repository and lists the recent ones.
// In the studio's side panel (`folded`) each helper is a closed section that opens on a click. On the repository page they are open.
function Fold({ folded, title, children }) {
  return folded ? (
    <details className="agent-fold">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  ) : (
    <>{children}</>
  );
}
export default function AgentPanel({ repositoryId, folded = false }) {
  const navigate = useNavigate();
  const [goal, setGoal] = useState("");
  const [brief, setBrief] = useState("");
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

  async function startStoryboard(event) {
    event.preventDefault();
    const text = brief.trim();
    if (!text) return;
    setBusy(true);
    setError("");
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal: text } });
    setBusy(false);
    if (!answer.ok) return setError(answer.data?.error ?? "The storyboard writer couldn't be started. Try again in a moment.");
    navigate(`/agent-runs/${answer.data.id}`);
  }
  return (
    <section className={`agent-panel${folded ? " agent-panel--folded" : ""}`} aria-labelledby="agent-title" data-testid="agent-panel">
      <Fold folded={folded} title="Tour Builder">
      <h3 id="agent-title" className={folded ? "visually-hidden" : undefined}>Tour Builder</h3>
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
      </Fold>
      <Fold folded={folded} title="Video storyboard">
      <h3 id="storyboard-title" className={folded ? "visually-hidden" : undefined}>Video storyboard</h3>
      <p className="acct-note">Describe a short video about this repository, for a demo or a launch. The helper reads the code and plans scenes made of text cards and diagrams. It only uses facts from your description and the code, so write any numbers or names you want in it yourself. You review the plan, and accepting makes a normal tour you can edit, narrate and export.</p>
      <form onSubmit={startStoryboard} aria-labelledby="storyboard-title" data-testid="storyboard-form">
        <div className="auth-field">
          <label htmlFor="storyboard-brief">What should the video say?</label>
          <textarea id="storyboard-brief" rows={4} maxLength={BRIEF_MAX} value={brief} onChange={(event) => setBrief(event.target.value)} placeholder="For example: a 45 second demo for hackathon judges. Who it is for, what problem it solves, and how the upload flow works." disabled={busy} />
          <span className="acct-note">
            {brief.length} of {BRIEF_MAX}
          </span>
        </div>
        <button type="submit" className="auth-button auth-button--primary" disabled={busy || !brief.trim()}>
          {busy ? "Starting..." : "Ask for a storyboard"}
        </button>
      </form>
      </Fold>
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