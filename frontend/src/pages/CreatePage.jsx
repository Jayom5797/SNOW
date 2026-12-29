import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { checkOutline } from "../../../shared/storyboard.js";
import { TOUR_LIMITS, validateTour } from "../../../shared/tour-schema.js";
import AccountLayout from "../components/account/AccountLayout.jsx";
import ModeChoice from "../components/make/ModeChoice.jsx";
import AgentProgress from "../components/agents/AgentProgress.jsx";
import BuildBoard from "../components/create/BuildBoard.jsx";
import OutlineEditor from "../components/create/OutlineEditor.jsx";
import { Beam } from "../components/fx/fx.jsx";
import PageTrail from "../components/nav/PageTrail.jsx";
import useAgentRun from "../hooks/useAgentRun.js";
import useSceneBuilder, { recallCreate, rememberCreate } from "../hooks/useSceneBuilder.js";
import useSceneDesigner from "../hooks/useSceneDesigner.js";
import useSceneVoices from "../hooks/useSceneVoices.js";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";
import { BRIEF_IDEAS, LENGTHS } from "../lib/make.js";
import { outlineFromProposal, placeholderContent } from "../lib/outline.js";
import { startOutline } from "../lib/sceneBuildRunner.js";
import StylePicker, { styleReady } from "../components/styles/StylePicker.jsx";
import { withoutWorkspace } from "../lib/workspace.js";
import { STYLES } from "../../../shared/styles.js";

const BRIEF_MAX = 800;

// The three steps, in the order a person goes through them.
const STEPS = [
  { id: "brief", label: "Brief" },
  { id: "scenes", label: "Scenes" },
  { id: "build", label: "Build" },
];
function Steps({ current }) {
  const at = STEPS.findIndex((step) => step.id === current);
  return (
    <ol className="make-steps" aria-label="Steps" data-testid="create-steps">
      {STEPS.map((step, index) => (
        <li key={step.id} data-state={index < at ? "done" : index === at ? "current" : "todo"} aria-current={index === at ? "step" : undefined}>
          <span className="make-steps__mark" aria-hidden="true">
            {index < at ? "\u2713" : index + 1}
          </span>
          <span>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

// Step one: which repository, and what the video should say. The helper answers with an outline, not a finished video.
function BriefStep() {
  const navigate = useNavigate();
  const [repositories, setRepositories] = useState({ status: "loading", list: [] });
  const [repositoryId, setRepositoryId] = useState("");
  const [brief, setBrief] = useState("");
  const [seconds, setSeconds] = useState(null);
  const [style, setStyle] = useState({ id: "auto" });
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setRepositories({ status: "loading", list: [] });
    const result = await backend.from("repositories").select("id,github_owner,github_name,snapshots(status)").order("created_at", { ascending: false }).limit(200);
    if (result.error) return setRepositories({ status: "error", list: [] });
    const ready = withoutWorkspace(result.data).filter((repository) => repository.snapshots?.some((snapshot) => snapshot.status === "ready"));
    setRepositories({ status: "ready", list: ready });
    setRepositoryId((current) => (ready.some((item) => item.id === current) ? current : (ready[0]?.id ?? "")));
    return undefined;
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  async function submit(event) {
    event.preventDefault();
    if (!brief.trim() || !repositoryId || busy || !styleReady(style)) return;
    setBusy(true);
    setError("");
    const started = await startOutline(apiFetch, { repositoryId, brief: brief.trim(), seconds, style });
    setBusy(false);
    if (!started.ok) return setError(started.message);
    navigate(`/create/${started.id}`);
    return undefined;
  }
  if (repositories.status === "loading") return <p className="acct-notice" role="status">Loading your repositories...</p>;
  if (repositories.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>Your repositories didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={load}>
          Try again
        </button>
      </div>
    );
  }
  if (repositories.list.length === 0) {
    return (
      <div className="acct-empty">
        <p>A video is made from a repository you have imported, so its code can be read.</p>
        <p>
          <Link to="/dashboard">Import a repository on the dashboard</Link>, then come back.
        </p>
      </div>
    );
  }
  return (
    <div className="make" data-testid="create-brief">
      <Steps current="brief" />
      <form className="make__form" onSubmit={submit} data-testid="create-form">
        <div className="auth-field">
          <label htmlFor="create-repository">What is the video about?</label>
          <select id="create-repository" value={repositoryId} onChange={(event) => setRepositoryId(event.target.value)} disabled={busy}>
            {repositories.list.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.github_owner}/{repository.github_name}
              </option>
            ))}
          </select>
        </div>
        <div className="auth-field">
          <label htmlFor="create-brief">What should the video say?</label>
          <Beam active={typing || busy} strength={0.7}>
            <div className="make__prompt">
              <textarea id="create-brief" rows={6} maxLength={BRIEF_MAX} value={brief} onChange={(event) => setBrief(event.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} placeholder="For example: an explainer for hackathon judges. Show how the models work together, a sample prediction with its confidence, and end with the project name." disabled={busy} />
              <span className="acct-note">
                {brief.length} of {BRIEF_MAX}
              </span>
            </div>
          </Beam>
          <div className="make-ideas" role="group" aria-label="Start from an idea">
            <span className="acct-note">Start from an idea:</span>
            {BRIEF_IDEAS.map((idea) => (
              <button key={idea.id} type="button" className="make-idea" onClick={() => setBrief(idea.text)}>
                {idea.label}
              </button>
            ))}
          </div>
        </div>
        <div className="auth-field">
          <label htmlFor="create-length">How long should it be?</label>
          <select id="create-length" value={seconds ?? ""} onChange={(event) => setSeconds(event.target.value ? Number(event.target.value) : null)}>
            {LENGTHS.map((item) => (
              <option key={item.label} value={item.seconds ?? ""}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <StylePicker value={style} onChange={setStyle} disabled={busy} />
        <p className="acct-note">The helper reads your code and proposes the scenes: what each one is for, not yet its words. You read them and change anything you like. Only then is each scene built, on its own, and put in the editor.</p>
        {error ? (
          <p className="auth-message auth-message--error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="auth-button auth-button--primary" disabled={busy || !brief.trim() || !repositoryId || !styleReady(style)} data-testid="create-start">
          {busy ? "Starting..." : "Plan the scenes"}
        </button>
      </form>
    </div>
  );
}

// Once the outline is confirmed the scenes are built. This is the whole screen while that happens, and it can be left and come back to.
function BuildView({ jobId, saved }) {
  const builder = useSceneBuilder({ key: jobId, tourId: saved.tourId, outline: saved.outline, brief: saved.brief, repositoryId: saved.repositoryId });
  const designer = useSceneDesigner({ tourId: saved.tourId, outline: saved.outline, states: builder.states });
  const voices = useSceneVoices({ tourId: saved.tourId, states: builder.states });
  return (
    <div className="make" data-testid="create-build">
      <Steps current="build" />
      <p className="acct-note" data-testid="create-brief-echo">
        Your brief: {saved.brief}
      </p>
      <BuildBoard outline={saved.outline} states={builder.states} summary={builder.summary} tourId={saved.tourId} onRetry={builder.retry} editorHref={`/tours/${saved.tourId}`} designer={designer} voices={voices} />
    </div>
  );
}

// Step two: the helper's outline, for the creator to change and confirm. Confirming makes the tour with one empty scene for each outline
// scene, so the whole video can be seen taking shape, and starts the builds.
function RunStep({ jobId }) {
  const run = useAgentRun(jobId);
  const [confirmed, setConfirmed] = useState(() => {
    const saved = recallCreate(jobId);
    return saved?.tourId && saved?.outline ? saved : null;
  });
  const [outline, setOutline] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const suggestion = run.suggestions.find((item) => item.proposal?.kind === "outline") ?? null;
  const row = run.run;
  useEffect(() => {
    if (suggestion && !outline && !confirmed) setOutline(outlineFromProposal(suggestion.proposal));
  }, [suggestion, outline, confirmed]);
  const job = run.job;
  const active = job && ["queued", "running"].includes(job.status);

  async function confirm() {
    const checked = checkOutline(outline);
    if (!checked.ok || busy) return;
    setBusy(true);
    setError("");
    const content = placeholderContent(checked.outline);
    const valid = validateTour(content);
    if (!valid.ok) {
      setBusy(false);
      return setError(`The scenes can't be made into a tour: ${valid.errors[0].message}`);
    }
    const tour = await backend.rpc("create_tour", { p_repository_id: row.repository_id, p_title: checked.outline.title.slice(0, TOUR_LIMITS.titleLength) });
    if (tour.error) {
      setBusy(false);
      return setError(/too_many_tours|at most/i.test(String(tour.error.message)) ? "You have reached the limit of tours. Delete one you don't use." : "The tour couldn't be created. Check your connection and try again.");
    }
    const tourId = tour.data;
    const draft = await backend.from("tour_drafts").select("id,revision").eq("tour_id", tourId).maybeSingle();
    const saved = draft.data ? await backend.from("tour_drafts").update({ content }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle() : null;
    if (!saved?.data) {
      setBusy(false);
      return setError("The tour was created, but its scenes couldn't be laid out. Open it from your tours, or try again.");
    }
    const memory = { tourId, outline: checked.outline, brief: row.goal, repositoryId: row.repository_id, jobs: {}, done: {}, failed: {}, notes: {} };
    rememberCreate(jobId, memory);
    if (suggestion) await run.decide(suggestion.id, "accepted");
    setBusy(false);
    setConfirmed(memory);
    return undefined;
  }

  if (confirmed) return <BuildView jobId={jobId} saved={confirmed} />;
  if (run.status === "loading") return <p className="acct-notice" role="status">Loading...</p>;
  if (run.status === "missing") {
    return (
      <div className="acct-notice" role="alert">
        <p>That run wasn't found.</p>
        <Link to="/create">Start a new video</Link>
      </div>
    );
  }
  const stopped = !active && !suggestion;
  return (
    <div className="make" data-testid="create-run">
      <Steps current="scenes" />
      {row ? <p className="acct-note" data-testid="create-brief-echo">Your brief: {row.goal}</p> : null}
      <p role="status" aria-live="polite" data-testid="create-status" className={active ? "visually-hidden" : undefined}>
        {active
          ? `The helper is reading the code and planning the scenes${job.message ? `: ${job.message}` : ""}.`
          : job?.status === "cancelled"
            ? "You cancelled this run."
            : job?.status === "failed"
              ? `The helper could not finish. ${job.error ?? ""}`
              : stopped
                ? `The helper stopped before it had an outline. ${row?.error ?? ""} Start again. A shorter or simpler brief usually helps.`
                : "The scenes are ready. Read them and change what you like."}
      </p>
      {active && !outline ? <AgentProgress job={job} run={row} steps={run.steps} cancelling={cancelling} noun="outline" onCancel={async () => { setCancelling(true); await run.cancel(); setCancelling(false); }} /> : null}
      {stopped ? (
        <p>
          <Link to="/create" className="auth-button auth-button--primary" data-testid="create-again">
            Start again
          </Link>
        </p>
      ) : null}
      {outline?.style ? (
        <p className="style-reason" data-testid="outline-style">
          <strong>Style: {outline.style.id === "custom" ? outline.style.name : STYLES[outline.style.id]?.name}.</strong>{" "}
          {outline.style.chosen_by === "auto" ? `Chosen by the helper. ${outline.style.why ?? ""}` : "Chosen by you."} You can change it in the editor.
        </p>
      ) : null}
      {outline && typeof suggestion?.proposal?.left_out === "string" && suggestion.proposal.left_out ? (
        <p className="acct-notice" data-testid="outline-left-out">
          <strong>Left out of the plan:</strong> {suggestion.proposal.left_out}
        </p>
      ) : null}
      {outline ? <OutlineEditor outline={outline} onChange={setOutline} onConfirm={confirm} busy={busy} error={error} /> : null}
    </div>
  );
}

export default function CreatePage() {
  const { jobId } = useParams();
  const saved = useMemo(() => (jobId ? recallCreate(jobId) : null), [jobId]);
  return (
    <AccountLayout title="Create a video" intro="Say what the video is for. A helper proposes the scenes. You change them and confirm, and each scene is then built on its own and put in the editor.">
      {() => (
        <>
          <PageTrail items={[{ label: "Create a video", to: "/create" }, ...(jobId ? [{ label: saved?.tourId ? "Build" : "Scenes" }] : [])]} fallback={{ to: "/dashboard", label: "Back to the dashboard" }} />
          {jobId ? (
            <RunStep jobId={jobId} />
          ) : (
            <>
              <ModeChoice current="create" />
              <BriefStep />
            </>
          )}
        </>
      )}
    </AccountLayout>
  );
}
