import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import AgentProgress from "../components/agents/AgentProgress.jsx";
import StoryboardSuggestion from "../components/agents/StoryboardSuggestion.jsx";
import DiagramPreview from "../components/tours/DiagramPreview.jsx";
import useAgentRun from "../hooks/useAgentRun.js";
import { backend } from "../lib/backend.js";
import { proposalToDiagram } from "../lib/proposal.js";

const STOP_TEXT = {
  finished: "The Tour Builder finished.",
  step_limit: "It stopped at its limit of 20 steps.",
  token_limit: "It stopped at its limit on how much text it may read and write.",
  stuck: "It kept sending answers that failed the checks, so it was stopped early to save cost. Try again, or word the goal more simply.",
  time_limit: "It stopped at its time limit of 5 minutes.",
  cancelled: "You cancelled this run.",
  error: "It stopped because of an error.",
};
const STATUS_TEXT = { queued: "Waiting to start", running: "Working" };
const clip = (text, length) => (text && text.length > length ? `${text.slice(0, length)}...` : (text ?? ""));
const cents = (value) => (Number(value) < 0.01 ? "under 1 cent" : `about $${Number(value).toFixed(2)}`);

function Suggestion({ suggestion, run, onDecide }) {
  const converted = proposalToDiagram(suggestion.proposal);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [created, setCreated] = useState(null);
  const pending = suggestion.status === "pending";

  async function accept() {
    if (!converted.ok) return setMessage(converted.message);
    setBusy(true);
    setMessage("");
    // The diagram is pinned to the import the agent read, so its code references stay true.
    const made = await backend.from("diagrams").insert({ repository_id: run.repository_id, snapshot_id: run.snapshot_id, name: converted.name, content: converted.content }).select("id").single();
    if (made.error) {
      setBusy(false);
      return setMessage(/too_many_diagrams|at most/i.test(made.error.message) ? "A repository can have at most 200 diagrams. Delete one you don't use." : "The diagram couldn't be added. Check your connection and try again.");
    }
    setCreated(made.data.id);
    const decided = await onDecide(suggestion.id, "accepted");
    setBusy(false);
    if (!decided) setMessage("The diagram was added, but this suggestion couldn't be marked as accepted. Reload the page.");
  }
  async function reject() {
    setBusy(true);
    setMessage("");
    const decided = await onDecide(suggestion.id, "rejected");
    setBusy(false);
    if (!decided) setMessage("That couldn't be saved. Check your connection and try again.");
  }

  return (
    <li className="suggestion" data-testid="suggestion" data-status={suggestion.status}>
      <h3>{suggestion.title}</h3>
      <p className="acct-note">
        {converted.ok ? `${converted.content.nodes.length} nodes and ${converted.content.edges.length} connections` : "This suggestion can't be shown."} Nothing is added to your diagrams until you accept it.
      </p>
      {converted.ok ? (
        <div className="suggestion__preview">
          <DiagramPreview diagram={converted.content} label={suggestion.title} />
        </div>
      ) : null}
      <ul className="suggestion__nodes">
        {suggestion.proposal.nodes.map((node) => (
          <li key={node.id}>
            <strong>{node.label}</strong>
            <ul>
              {node.references.map((reference) => (
                <li key={`${reference.path}-${reference.start_line}`}>
                  <code>{reference.path}</code>, lines {reference.start_line} to {reference.end_line}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {pending ? (
        <div className="scene-row__actions">
          <button type="button" className="auth-button auth-button--primary" onClick={accept} disabled={busy || !converted.ok}>
            Add to my diagrams
          </button>
          <button type="button" className="auth-button auth-button--ghost" onClick={reject} disabled={busy}>
            Reject
          </button>
        </div>
      ) : (
        <p role="status" data-testid="decision">
          {suggestion.status === "accepted" ? "Added to your diagrams." : "Rejected."}{" "}
          {created ? <Link to={`/diagrams/${created}`}>Open the diagram to edit it</Link> : suggestion.status === "accepted" ? <Link to="/diagrams">See your diagrams</Link> : null}
        </p>
      )}
      {message ? (
        <p className="auth-message auth-message--error" role="alert">
          {message}
        </p>
      ) : null}
    </li>
  );
}

function RunView({ jobId }) {
  const run = useAgentRun(jobId);
  const [cancelling, setCancelling] = useState(false);

  if (run.status === "loading") return <p className="acct-notice" role="status">Loading the run...</p>;
  if (run.status === "missing") {
    return (
      <div className="acct-notice" role="alert">
        <p>That run wasn't found. It may belong to another account.</p>
        <Link to="/dashboard">Back to the dashboard</Link>
      </div>
    );
  }
  if (run.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>The run didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={run.reload}>
          Try again
        </button>
      </div>
    );
  }

  const { job, run: row } = run;
  const active = ["queued", "running"].includes(job.status);
  const name = row?.repository ? `${row.repository.github_owner}/${row.repository.github_name}` : null;
  const pending = run.suggestions.filter((item) => item.status === "pending").length;

  async function cancel() {
    setCancelling(true);
    await run.cancel();
    setCancelling(false);
  }

  return (
    <div className="agent-run">
      <header className="agent-run__head">
        <p>
          <Link to={row ? `/repositories/${row.repository_id}` : "/dashboard"}>{name ? `Back to ${name}` : "Back"}</Link>
        </p>
        <h2>Tour Builder</h2>
        {row ? <p data-testid="goal">Goal: {row.goal}</p> : null}
        <p role="status" aria-live="polite" data-testid="run-status">
          {active
            ? `${STATUS_TEXT[job.status]}${job.message ? `: ${job.message}` : ""}${row ? `. ${row.step_count} steps so far.` : ""}`
            : job.status === "cancelled"
              ? "You cancelled this run."
              : job.status === "failed"
              ? `This run failed. ${job.error ?? ""}`
              : row
                ? `${STOP_TEXT[row.stop_reason] ?? "This run ended."}`
                : `This run ${job.status}.`}
        </p>
        {active ? (
          <>
            <AgentProgress job={job} run={row} steps={run.steps} noun="proposal" />
            <button type="button" className="auth-button auth-button--ghost" onClick={cancel} disabled={cancelling}>
              {cancelling ? "Cancelling..." : "Cancel this run"}
            </button>
          </>
        ) : null}
        {row && !active ? (
          <p className="acct-note" data-testid="run-cost">
            {row.step_count} steps, {(row.input_tokens + row.output_tokens).toLocaleString("en-US")} tokens, {cents(row.cost_estimate)} on {row.model.split(".").pop()}. The cost is an estimate from the model's published price.
          </p>
        ) : null}
      </header>

      <section aria-labelledby="suggestions-title">
        <h2 id="suggestions-title">What it proposes</h2>
        {run.suggestions.length === 0 ? (
          <p className="acct-note">{active ? "Nothing yet. A proposal appears here when the Tour Builder has one." : "It didn't propose anything."}</p>
        ) : (
          <>
            {pending > 0 ? <p className="acct-note">{pending === 1 ? "1 suggestion is" : `${pending} suggestions are`} waiting for your decision.</p> : null}
            <ul className="suggestions">
              {run.suggestions.map((suggestion) => (
                suggestion.proposal?.kind === "storyboard" ? <StoryboardSuggestion key={suggestion.id} suggestion={suggestion} run={row} onDecide={run.decide} /> : <Suggestion key={suggestion.id} suggestion={suggestion} run={row} onDecide={run.decide} />
              ))}
            </ul>
          </>
        )}
        {row?.summary && !active ? <p className="acct-note">Its own summary: {clip(row.summary.replace(/<\/?thinking>/g, "").trim(), 400)}</p> : null}
      </section>

      <section aria-labelledby="steps-title">
        <h2 id="steps-title">What it did</h2>
        {run.steps.length === 0 ? (
          <p className="acct-note">No steps yet.</p>
        ) : (
          <details>
            <summary>{run.steps.length} steps. Every file it read and every request it made.</summary>
            <ol className="agent-steps" data-testid="steps">
              {run.steps.map((step) => (
                <li key={step.id} data-error={step.is_error ? "true" : "false"}>
                  <strong>{step.kind === "model" ? "The model answered" : step.tool}</strong>
                  {step.input ? <code>{clip(step.input, 140)}</code> : null}
                  {step.output ? <span>{clip(step.output.replace(/\s+/g, " "), 200)}</span> : null}
                </li>
              ))}
            </ol>
          </details>
        )}
      </section>
    </div>
  );
}

export default function AgentRunPage() {
  const { jobId } = useParams();
  return (
    <AccountLayout title="Tour Builder" intro="An AI helper that reads your imported code and proposes diagrams. It can't change anything. You decide.">
      {() => <RunView jobId={jobId} />}
    </AccountLayout>
  );
}