import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import AgentProgress from "../components/agents/AgentProgress.jsx";
import { Beam, Bot } from "../components/fx/fx.jsx";
import VoiceChoice from "../components/make/VoiceChoice.jsx";
import StoryboardSuggestion from "../components/agents/StoryboardSuggestion.jsx";
import useAgentRun from "../hooks/useAgentRun.js";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";
import { acceptStoryboard } from "../lib/storyboard-accept.js";
import { makeProgress, nextToRecord, voiceScenes, voiceSummary } from "../lib/make.js";
import { FIRST_RUN_KEY, FIRST_TOUR_KEY, FIRST_VIDEO } from "../lib/onboarding.js";

const BRIEF_MAX = 800;
const TOUR_KEY = "codetrail.make.tour.";
const AUTO_KEY = "codetrail.make.auto";

function Stepper({ steps }) {
  return (
    <ol className="make-steps" aria-label="Steps">
      {steps.map((step, index) => (
        <li key={step.id} data-state={step.state} aria-current={step.state === "current" ? "step" : undefined}>
          <span className="make-steps__mark" aria-hidden="true">{step.state === "done" ? "✓" : index + 1}</span>
          <span>{step.label}</span>
          {step.state === "problem" ? <span className="visually-hidden"> (needs attention)</span> : null}
        </li>
      ))}
    </ol>
  );
}

// The first step: which repository, and what the video should say.
function StartForm() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [repositories, setRepositories] = useState({ status: "loading", list: [] });
  const [repositoryId, setRepositoryId] = useState(params.get("repository") ?? "");
  // The first-video guide opens this page with ?first=1: a short brief is already written, the length is 10 seconds, and the whole
  // video is made in one go. Anyone can still change the brief.
  const first = params.get("first") === "1";
  const [brief, setBrief] = useState(first ? FIRST_VIDEO.brief : "");
  // "Make the whole video for me": plan, tour and an AI voice in one go, then the finished video. Remembered between visits.
  const [automatic, setAutomatic] = useState(() => first || window.localStorage.getItem(AUTO_KEY) !== "off");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRepositories({ status: "loading", list: [] });
    const result = await backend.from("repositories").select("id,github_owner,github_name,snapshots(status)").order("created_at", { ascending: false }).limit(200);
    if (result.error) return setRepositories({ status: "error", list: [] });
    const ready = result.data.filter((repository) => repository.snapshots?.some((snapshot) => snapshot.status === "ready"));
    setRepositories({ status: "ready", list: ready });
    setRepositoryId((current) => (ready.some((item) => item.id === current) ? current : (ready[0]?.id ?? "")));
    return undefined;
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function start(event) {
    event.preventDefault();
    const goal = brief.trim();
    if (!goal || !repositoryId || busy) return;
    setBusy(true);
    setError("");
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal, ...(first ? { seconds: FIRST_VIDEO.seconds } : {}) } });
    setBusy(false);
    if (!answer.ok) return setError(answer.data?.error ?? "The helper couldn't be started. Try again in a moment.");
    if (first) window.localStorage.setItem(FIRST_RUN_KEY, answer.data.id);
    navigate(`/make/${answer.data.id}${automatic ? "?auto=1" : ""}`);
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
    <div className="make">
      <Stepper steps={makeProgress({ jobStatus: "none", hasPlan: false, decision: null, hasTour: false }).steps.map((step) => (step.id === "brief" ? { ...step, state: "current" } : { ...step, state: "todo" }))} />
      <form className="make__form" onSubmit={start} data-testid="make-form">
        <div className="auth-field">
          <label htmlFor="make-repository">What is the video about?</label>
          <select id="make-repository" value={repositoryId} onChange={(event) => setRepositoryId(event.target.value)} disabled={busy}>
            {repositories.list.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.github_owner}/{repository.github_name}
              </option>
            ))}
          </select>
        </div>
        <div className="auth-field">
          <label htmlFor="make-brief">What should the video say?</label>
          <Beam active={typing || busy} strength={0.7}>
            <div className="make__prompt">
              <textarea id="make-brief" rows={6} maxLength={BRIEF_MAX} value={brief} onChange={(event) => setBrief(event.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} placeholder="For example: a 45 second demo for hackathon judges. Who it is for, what problem it solves, and how the upload flow works." disabled={busy} />
              <span className="acct-note">
                {brief.length} of {BRIEF_MAX}
              </span>
            </div>
          </Beam>
        </div>
        {first ? <p className="acct-note" data-testid="make-first">First video: about {FIRST_VIDEO.seconds} seconds, three short scenes, with an AI voice. Change the brief if you like.</p> : null}
        <p className="acct-note">The helper reads the code and plans the scenes: text cards and diagrams, each with the words to say. It only uses facts from your description and the code, so write any numbers or names you want in it. You review the plan before anything is made. A run takes a few minutes and costs a few cents.</p>
        <label className="make__auto" data-testid="make-auto">
          <input type="checkbox" checked={automatic} onChange={(event) => { setAutomatic(event.target.checked); window.localStorage.setItem(AUTO_KEY, event.target.checked ? "on" : "off"); }} />
          <span>
            <strong>Make the whole video for me</strong>
            <small>The plan becomes a tour and an AI voice reads each scene. The video says the voice is made by AI. You open the editor only if something needs changing. Turn this off to review the plan first and record your own voice.</small>
          </span>
        </label>
        <button type="submit" className="auth-button auth-button--primary" disabled={busy || !brief.trim() || !repositoryId}>
          {busy ? "Starting..." : automatic ? "Make my video" : "Start the plan"}
        </button>
        {error ? (
          <p className="auth-message auth-message--error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}

// The tour's scenes, read again when the person comes back from recording in the studio.
function useTourScenes(tourId) {
  const [state, setState] = useState({ status: tourId ? "loading" : "none", content: null });
  const load = useCallback(async () => {
    if (!tourId) return;
    const result = await backend.from("tour_drafts").select("content").eq("tour_id", tourId).maybeSingle();
    setState(result.error || !result.data ? { status: "error", content: null } : { status: "ready", content: result.data.content });
  }, [tourId]);
  useEffect(() => {
    load();
    const refresh = () => document.visibilityState === "visible" && load();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
  return { ...state, reload: load };
}

function RunFlow({ jobId }) {
  const run = useAgentRun(jobId);
  const [params] = useSearchParams();
  const auto = params.get("auto") === "1";
  const [autoState, setAutoState] = useState({ phase: "waiting", message: "" });
  const autoStarted = useRef(false);
  const [tourId, setTourId] = useState(() => window.localStorage.getItem(TOUR_KEY + jobId));
  const [cancelling, setCancelling] = useState(false);
  const suggestion = run.suggestions.find((item) => item.proposal?.kind === "storyboard") ?? null;
  const row = run.run;
  const scenes = useTourScenes(tourId);
  const list = useMemo(() => voiceScenes(scenes.content), [scenes.content]);
  const recorded = list.filter((scene) => scene.recorded).length;
  const next = nextToRecord(list);

  const found = (id) => {
    window.localStorage.setItem(TOUR_KEY + jobId, id);
      window.localStorage.setItem(FIRST_TOUR_KEY, id);
    setTourId(id);
  };
  // Make the whole video for me: when the plan is ready it is accepted at once (a private tour, nothing is published), and the
  // voice step below then makes the voices by itself. A plan that cannot be accepted stops here and says why.
  useEffect(() => {
    if (!auto || autoStarted.current || tourId || !suggestion || suggestion.status !== "pending" || !row) return;
    autoStarted.current = true;
    setAutoState({ phase: "working", message: "" });
    (async () => {
      const result = await acceptStoryboard(row, suggestion.proposal);
      if (!result.ok) return setAutoState({ phase: "failed", message: result.message });
      found(result.tourId);
      const decided = await run.decide(suggestion.id, "accepted");
      return setAutoState({ phase: decided ? "done" : "failed", message: decided ? "" : "The tour was made, but the plan could not be marked as accepted. Reload the page." });
    })();
  }, [auto, tourId, suggestion?.id, suggestion?.status, row?.id]);
  // Back on another device, or after the browser forgot: the accepted plan's tour is the newest one with its title.
  useEffect(() => {
    if (tourId || suggestion?.status !== "accepted" || !row) return;
    backend.from("tours").select("id").eq("repository_id", row.repository_id).eq("title", suggestion.title).order("created_at", { ascending: false }).limit(1).maybeSingle().then(({ data }) => data && found(data.id));
  }, [tourId, suggestion?.status, row?.repository_id]);

  if (run.status === "loading") return <p className="acct-notice" role="status">Loading...</p>;
  if (run.status === "missing") {
    return (
      <div className="acct-notice" role="alert">
        <p>That video wasn't found. It may belong to another account.</p>
        <Link to="/make">Start a new one</Link>
      </div>
    );
  }
  if (run.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>This page didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={run.reload}>
          Try again
        </button>
      </div>
    );
  }

  const { job } = run;
  const active = ["queued", "running"].includes(job.status);
  const progress = makeProgress({ jobStatus: job.status, hasPlan: Boolean(suggestion), decision: suggestion?.status ?? null, hasTour: Boolean(tourId), recorded, total: list.length });
  const accepted = suggestion?.status === "accepted" && tourId;

  return (
    <div className="make" data-step={progress.current}>
      <Stepper steps={progress.steps} />
      {row ? <p className="acct-note" data-testid="make-brief">Your brief: {row.goal}</p> : null}

      {!accepted ? (
        <section aria-labelledby="make-plan-title" className="make__panel">
          <h2 id="make-plan-title">The plan</h2>
          <p role="status" aria-live="polite" data-testid="make-status" className={active ? "visually-hidden" : undefined}>
            {active
              ? `The helper is reading the code and planning the scenes${job.message ? `: ${job.message}` : ""}.${row ? ` ${row.step_count} steps so far.` : ""}`
              : job.status === "cancelled"
                ? "You cancelled this run."
                : job.status === "failed"
                  ? `The helper could not finish. ${job.error ?? ""}`
                  : suggestion?.status === "rejected"
                    ? "You rejected that plan."
                    : suggestion
                      ? "The plan is ready. Read it, then make it a tour, or reject it."
                      : "The helper finished without a plan."}
          </p>
          {active ? <AgentProgress job={job} run={row} steps={run.steps} cancelling={cancelling} noun="video plan" onCancel={async () => { setCancelling(true); await run.cancel(); setCancelling(false); }} /> : null}
          {suggestion && suggestion.status !== "rejected" ? (
            <ul className="suggestions">
              <StoryboardSuggestion suggestion={suggestion} run={row} onDecide={run.decide} onAccepted={found} />
            </ul>
          ) : null}
          {auto && autoState.phase === "working" ? <p role="status" className="acct-note" data-testid="make-auto-status">Making the tour from the plan...</p> : null}
          {autoState.phase === "failed" ? <p role="alert" className="auth-message auth-message--error">{autoState.message}</p> : null}
          {!active && (!suggestion || suggestion.status === "rejected") ? (
            <p>
              <Link to={row ? `/make?repository=${row.repository_id}` : "/make"} className="auth-button auth-button--primary">
                Start again
              </Link>
            </p>
          ) : null}
          <p className="acct-note">
            <Link to={`/agent-runs/${jobId}`}>See every step the helper took</Link>
          </p>
        </section>
      ) : (
        <>
          <section aria-labelledby="make-voice-title" className="make__panel" data-testid="make-voice">
            <h2 id="make-voice-title">Your voice</h2>
            <p>Each scene has the words to say. Record them in your own voice, one scene at a time. A scene you skip plays as a card for the time shown, with no sound.</p>
            <p role="status" data-testid="make-voice-summary">
              {scenes.status === "loading" ? "Loading the scenes..." : scenes.status === "error" ? "The scenes didn't load. Reload the page." : voiceSummary(recorded, list.length)}
            </p>
            {auto && list.length > 0 && list.every((scene) => scene.recorded || !scene.script) ? (
              <div className="make__ready" data-testid="make-ready">
                <Bot mood="idle" kind="clover" size={56} label="The helper" />
                <h3>Your video is ready</h3>
                <p>{list.filter((scene) => scene.voice).length} {list.filter((scene) => scene.voice).length === 1 ? "scene is" : "scenes are"} read by an AI voice, and the video says so. Watch it, and open the editor only if something needs to change.</p>
                <p className="make__links">
                  <Link to={`/tours/${tourId}/preview`} className="auth-button auth-button--primary">
                    Watch it
                  </Link>
                  <Link to={`/tours/${tourId}`} className="auth-button auth-button--ghost">
                    Edit it
                  </Link>
                  <Link to={`/tours/${tourId}?panel=publish`} className="auth-button auth-button--ghost">
                    Publish a link
                  </Link>
                </p>
              </div>
            ) : null}
            <VoiceChoice tourId={tourId} scenes={list} onChanged={scenes.reload} autoStart={auto && scenes.status === "ready"} />
            <ol className="make-scenes">
              {list.map((scene) => (
                <li key={scene.key} data-recorded={scene.recorded ? "true" : "false"}>
                  <div>
                    <strong>
                      {scene.number}. {scene.title}
                    </strong>{" "}
                    <span className="make-scenes__state">{scene.recorded ? (scene.voice ? `AI voice (${scene.voice}), ${scene.seconds} s` : `Recorded, ${scene.seconds} s`) : `Not recorded, ${scene.seconds} s card`}</span>
                    {scene.script ? <p className="make-scenes__script">{scene.script}</p> : null}
                  </div>
                  <Link to={`/tours/${tourId}?record=${scene.key}`} className="auth-button auth-button--ghost" aria-label={`${scene.recorded ? "Record again" : "Record"} scene ${scene.number}, ${scene.title}`}>
                    {scene.recorded ? "Record again" : "Record"}
                  </Link>
                </li>
              ))}
            </ol>
            {next ? (
              <p>
                <Link to={`/tours/${tourId}?record=${next.key}`} className="auth-button auth-button--primary">
                  Record scene {next.number}
                </Link>
              </p>
            ) : null}
          </section>
          <section aria-labelledby="make-share-title" className="make__panel" data-testid="make-share">
            <h2 id="make-share-title">Watch it and share it</h2>
            <p className="make__links">
              <Link to={`/tours/${tourId}/preview`} className="auth-button auth-button--ghost">
                Preview the tour
              </Link>
              <Link to={`/tours/${tourId}`} className="auth-button auth-button--ghost">
                Edit it in the studio
              </Link>
              <Link to={`/tours/${tourId}?panel=publish`} className="auth-button auth-button--primary">
                Publish a link
              </Link>
            </p>
            <p className="acct-note">To get a video file, publish the tour, then run <code>npm run export-tour -w backend -- &lt;the link&gt; --out video.mp4</code> on your own computer. It needs Chrome and ffmpeg. Add <code>--transition fade</code> for a short blend between scenes, and <code>--music song.mp3</code> (a file you have the right to use) for music that gets quieter while you speak.</p>
          </section>
        </>
      )}
    </div>
  );
}

export default function MakeVideoPage() {
  const { jobId } = useParams();
  return (
    <AccountLayout title="Make a video" intro="Say what the video is for. A helper plans it from your code and writes the words. You review the plan, record your voice, and share it.">
      {() => (jobId ? <RunFlow jobId={jobId} /> : <StartForm />)}
    </AccountLayout>
  );
}
