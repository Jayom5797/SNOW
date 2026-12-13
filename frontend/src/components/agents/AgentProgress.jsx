import { useEffect, useState } from "react";
import { elapsedText, phaseOf, recentActivity } from "../../lib/agentProgress.js";
import Orb from "../ui/Orb.jsx";
import { Working } from "../fx/fx.jsx";

/**
 * What an agent run is doing right now: a moving orb, a heading for the phase, the last few things it did in plain
 * words, how long it has been going, and a Cancel button. The page that uses it keeps its own status text for
 * screen readers (role "status"); the activity list is a quiet extra, so it is not announced.
 */
export default function AgentProgress({ job, run, steps, onCancel, cancelling = false, noun = "plan" }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const phase = phaseOf(steps);
  const activity = recentActivity(steps);
  const queued = job.status === "queued";
  return (
    <Working working={!queued}>
    <div className="agent-progress" data-testid="agent-progress" data-phase={phase.orb}>
      <Orb state={queued ? "breathing" : phase.orb} size={64} label={queued ? "Waiting to start" : phase.heading} />
      <div className="agent-progress__body">
        <p className="agent-progress__heading">{queued ? "Waiting for a free worker" : phase.heading}</p>
        <p className="agent-progress__meta" data-testid="agent-progress-meta">
          {run ? `${run.step_count} ${run.step_count === 1 ? "step" : "steps"}` : "No steps yet"}
          {" · "}
          {elapsedText(job.created_at, now) || "0:00"} so far
          {job.message ? ` · ${job.message}` : ""}
        </p>
        {activity.length > 0 ? (
          <ul className="agent-progress__list" aria-label={`What the helper did so far while making the ${noun}`}>
            {activity.map((item) => (
              <li key={item.id} data-failed={item.failed ? "true" : "false"}>
                {item.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="agent-progress__hint">It reads your repository the way you would, a few files at a time. In our tests a plan took about half a minute.</p>
        )}
        {onCancel ? (
          <button type="button" className="auth-button auth-button--ghost" disabled={cancelling} onClick={onCancel}>
            {cancelling ? "Cancelling..." : "Cancel"}
          </button>
        ) : null}
      </div>
    </div>
    </Working>
  );
}
