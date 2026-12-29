import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { withoutWorkspace } from "../lib/workspace.js";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AI_VOICES, DEFAULT_VOICE } from "../../../shared/voices.js";
import AccountLayout from "../components/account/AccountLayout.jsx";
import ModeChoice from "../components/make/ModeChoice.jsx";
import AgentProgress from "../components/agents/AgentProgress.jsx";
import StoryboardSuggestion from "../components/agents/StoryboardSuggestion.jsx";
import { Beam, Bot } from "../components/fx/fx.jsx";
import { CancelDialog, ReadyDialog, RejectDialog, StartDialog } from "../components/make/MakeDialogs.jsx";
import VoiceChoice from "../components/make/VoiceChoice.jsx";
import PageTrail from "../components/nav/PageTrail.jsx";
import useAgentRun from "../hooks/useAgentRun.js";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";
import { BRIEF_IDEAS, LENGTHS, STEP_TITLES, makeProgress, neighbours, nextToRecord, reachableSteps, resolveStep, stepAddress, voiceScenes, voiceSummary } from "../lib/make.js";
import { withReturn } from "../lib/nav.js";
import { FIRST_RUN_KEY, FIRST_TOUR_KEY, FIRST_VIDEO } from "../lib/onboarding.js";
import { acceptStoryboard } from "../lib/storyboard-accept.js";

const BRIEF_MAX = 800;
const TOUR_KEY = "snow.make.tour.";
const AUTO_KEY = "snow.make.auto";
const READY_KEY = "snow.make.ready.";
const MARK_DONE = "\u2713";

/** The four steps. Once there is a run, each step that can be opened is a link, so a person can move to any of them and back. */
function Stepper({ steps, jobId = null, auto = false, shown = null, can = null, briefHref = "/make" }) {
  return (
    <ol className="make-steps" aria-label="Steps" data-testid="make-steps">
      {steps.map((step, index) => {
        const mark = (
          <span className="make-steps__mark" aria-hidden="true">
            {step.state === "done" ? MARK_DONE : index + 1}
          </span>
        );
        const target = !jobId ? null : step.id === "brief" ? briefHref : can?.[step.id] ? stepAddress(jobId, step.id, { auto }) : null;
        const label = target ? (
          <Link to={target} aria-current={shown === step.id ? "step" : undefined} data-testid={`step-link-${step.id}`}>
            {step.label}
          </Link>
        ) : (
          <span aria-disabled={jobId && !can?.[step.id] ? "true" : undefined}>{step.label}</span>
        );
        return (
          <li key={step.id} data-state={step.state} aria-current={!jobId && step.state === "current" ? "step" : undefined}>
            {mark}
            {label}
            {step.state === "problem" ? <span className="visually-hidden"> (needs attention)</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

const storedVoiceName = () => {
  const id = window.localStorage.getItem("snow.voice");
  return AI_VOICES.some((voice) => voice.id === id) ? id : DEFAULT_VOICE;
};

// The first step: which repository, and what the video should say. Pressing the button opens a popup that says what is about to happen.
function StartForm() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // The first-video guide opens this page with ?first=1: a short brief is already written, the length is 10 seconds, and the whole
  // video is made in one go. Anyone can still change all of it.
  const first = params.get("first") === "1";
  const [repositories, setRepositories] = useState({ status: "loading", list: [] });
  const [repositoryId, setRepositoryId] = useState(params.get("repository") ?? "");
  const [brief, setBrief] = useState(first ? FIRST_VIDEO.brief : "");
  const [lengthSeconds, setLengthSeconds] = useState(first ? FIRST_VIDEO.seconds : null);
  // "Make the whole video for me": plan, tour and an AI voice in one go, then the finished video. Remembered between visits.
  const [automatic, setAutomatic] = useState(() => first || window.localStorage.getItem(AUTO_KEY) !== "off");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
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
  const chosen = repositories.list.find((item) => item.id === repositoryId);
  const lengthLabel = LENGTHS.find((item) => item.seconds === lengthSeconds)?.label ?? "Let the helper choose";
  function review(event) {
    event.preventDefault();
    if (!brief.trim() || !repositoryId || busy) return;
    setError("");
    setConfirming(true);
  }
  async function start() {
    const goal = brief.trim();
    if (!goal || !repositoryId || busy) return;
    setBusy(true);
    setError("");
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal, ...(lengthSeconds ? { seconds: lengthSeconds } : {}) } });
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
      <div className="make-layout">
        <form className="make__form" onSubmit={review} data-testid="make-form">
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
            <div className="make-ideas" role="group" aria-label="Start from an idea">
              <span className="acct-note">Start from an idea:</span>
              {BRIEF_IDEAS.map((idea) => (
                <button key={idea.id} type="button" className="make-idea" onClick={() => setBrief(idea.text)} data-testid={`idea-${idea.id}`}>
                  {idea.label}
                </button>
              ))}
            </div>
          </div>
          <div className="auth-field">
            <label htmlFor="make-length">How long should it be?</label>
            <select id="make-length" value={lengthSeconds ?? ""} onChange={(event) => setLengthSeconds(event.target.value ? Number(event.target.value) : null)}>
              {LENGTHS.map((item) => (
                <option key={item.label} value={item.seconds ?? ""}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="acct-note">The helper keeps the scenes and the words inside this length. A voice speaks about two and a half words a second.</span>
          </div>
          {first ? <p className="acct-note" data-testid="make-first">First video: about {FIRST_VIDEO.seconds} seconds, three short scenes, with an AI voice. Change the brief if you like. A window asks you to confirm before anything starts.</p> : null}
          <p className="acct-note">The helper reads the code and plans the scenes: text cards and diagrams, each with the words to say. It only uses facts from your description and the code, so write any numbers or names you want in it. You review the plan before anything is made.</p>
          <p className="acct-note" data-testid="make-create-link">Want to read and change the scenes first, and have each one built on its own? <Link to="/create">Create a video scene by scene</Link>.</p>
          <label className="make__auto" data-testid="make-auto">
            <input type="checkbox" checked={automatic} onChange={(event) => { setAutomatic(event.target.checked); window.localStorage.setItem(AUTO_KEY, event.target.checked ? "on" : "off"); }} />
            <span>
              <strong>Make the whole video for me</strong>
              <small>The plan becomes a tour and an AI voice reads each scene. The video says the voice is made by AI. You open the editor only if something needs changing. Turn this off to review the plan first and record your own voice.</small>
            </span>
          </label>
          <button type="submit" className="auth-button auth-button--primary" disabled={busy || !brief.trim() || !repositoryId}>
            {automatic ? "Make my video" : "Start the plan"}
          </button>
        </form>
        <aside className="make-next" aria-label="What happens next">
          <h2>What happens next</h2>
          <ol>
            <li>
              <strong>Plan</strong>
              <span>The helper reads your code and writes the scenes. Usually under a minute.</span>
            </li>
            <li>
              <strong>Voice</strong>
              <span>An AI voice reads each scene, or you record your own.</span>
            </li>
            <li>
              <strong>Share</strong>
              <span>Watch it, change it in the studio, publish a link, or export an MP4.</span>
            </li>
          </ol>
          <p className="acct-note">Every step has a way back, and everything stays private until you publish.</p>
        </aside>
      </div>
      {confirming ? <StartDialog repository={chosen ? `${chosen.github_owner}/${chosen.github_name}` : ""} brief={brief.trim()} lengthLabel={lengthLabel} automatic={automatic} voiceName={storedVoiceName()} busy={busy} error={error} onStart={start} onClose={() => setConfirming(false)} /> : null}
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

/** Back and forward between the steps, at the foot of each one. */
function StepNav({ jobId, auto, step, can, briefHref }) {
  const { previous, next } = neighbours(step);
  return (
    <nav className="make-nav" aria-label="Move between steps" data-testid="make-nav">
      {previous ? (
        <Link to={stepAddress(jobId, previous, { auto })} className="auth-button auth-button--ghost" data-testid="make-back">
          Back: {STEP_TITLES[previous]}
        </Link>
      ) : (
        <Link to={briefHref} className="auth-button auth-button--ghost" data-testid="make-back">
          Back: change the brief
        </Link>
      )}
      {next ? (
        can[next] ? (
          <Link to={stepAddress(jobId, next, { auto })} className="auth-button auth-button--primary" data-testid="make-next">
            Next: {STEP_TITLES[next]}
          </Link>
        ) : (
          <span className="acct-note" data-testid="make-next-locked">
            Next: {STEP_TITLES[next]} opens once the plan has become a tour.
          </span>
        )
      ) : (
        <Link to="/make" className="auth-button auth-button--ghost" data-testid="make-another">
          Make another video
        </Link>
      )}
    </nav>
  );
}

function RunFlow({ jobId }) {
  const run = useAgentRun(jobId);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const auto = params.get("auto") === "1";
  const [autoState, setAutoState] = useState({ phase: "waiting", message: "" });
  const autoStarted = useRef(false);
  const [tourId, setTourId] = useState(() => window.localStorage.getItem(TOUR_KEY + jobId));
  const [cancelling, setCancelling] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind: "cancel" } or { kind: "reject", go }
  const [readyOpen, setReadyOpen] = useState(false);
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
  // The whole video is made: say so once in this browser session, in a popup.
  const everyScene = auto && list.length > 0 && list.every((scene) => scene.recorded || !scene.script);
  useEffect(() => {
    if (!everyScene || !tourId) return;
    if (window.sessionStorage.getItem(READY_KEY + tourId)) return;
    setReadyOpen(true);
  }, [everyScene, tourId]);
  // Which step to show when the address does not name one. It is worked out when the page opens and then only moves forward by itself
  // at two moments: the plan has just become a tour (to the voice), and, when the whole video is being made for the person, every scene
  // has its voice (to the share step). It never jumps while someone is reading or while voices are being made by hand.
  const loaded = run.status !== "loading" && run.status !== "missing" && run.status !== "error";
  const hasTourNow = Boolean(suggestion?.status === "accepted" && tourId);
  const baseProgress = makeProgress({ jobStatus: run.job?.status ?? "none", hasPlan: Boolean(suggestion), decision: suggestion?.status ?? null, hasTour: Boolean(tourId), recorded, total: list.length });
  const [fallbackStep, setFallbackStep] = useState(null);
  useEffect(() => {
    if (!loaded) return;
    if (tourId && scenes.status === "loading" && fallbackStep === null) return;
    const wanted = resolveStep(null, baseProgress, { hasTour: hasTourNow });
    setFallbackStep((previous) => {
      if (previous === null) return wanted;
      if (previous === "plan" && hasTourNow) return auto && everyScene ? "share" : "voice";
      if (previous === "voice" && auto && everyScene) return "share";
      return previous;
    });
  }, [loaded, hasTourNow, tourId, scenes.status, everyScene, auto, baseProgress.current]);
  function closeReady() {
    if (tourId) window.sessionStorage.setItem(READY_KEY + tourId, "1");
    setReadyOpen(false);
  }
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
  const progress = baseProgress;
  const accepted = suggestion?.status === "accepted" && tourId;
  const can = reachableSteps({ hasTour: Boolean(accepted) });
  const step = resolveStep(params.get("step"), { current: fallbackStep ?? resolveStep(null, progress, { hasTour: Boolean(accepted) }) }, { hasTour: Boolean(accepted) });
  const briefHref = row ? `/make?repository=${row.repository_id}` : "/make";
  const here = stepAddress(jobId, step, { auto });
  const toStudio = (path) => withReturn(path, here);
  const voiced = list.filter((scene) => scene.voice).length;

  const planView = (
    <section aria-labelledby="make-plan-title" className="make__panel" data-testid="make-plan">
      <h2 id="make-plan-title">The plan</h2>
      <p role="status" aria-live="polite" data-testid="make-status" className={active ? "visually-hidden" : undefined}>
        {active
          ? `The helper is reading the code and planning the scenes${job.message ? `: ${job.message}` : ""}.${row ? ` ${row.step_count} steps so far.` : ""}`
          : job.status === "cancelled"
            ? "You cancelled this run."
            : job.status === "failed"
              ? `The helper could not finish. ${job.error ?? ""}`
              : row?.status === "stopped" && !suggestion
                ? `The helper stopped before it had a plan. ${row.error ?? ""} Start again. A shorter or simpler brief, or a longer video, usually helps.`
                : suggestion?.status === "rejected"
                ? "You rejected that plan."
                : accepted
                  ? "The plan became a tour. Choose who reads it in the next step."
                  : suggestion
                    ? "The plan is ready. Read it, then make it a tour, or reject it."
                    : "The helper finished without a plan."}
      </p>
      {active ? <AgentProgress job={job} run={row} steps={run.steps} cancelling={cancelling} noun="video plan" onCancel={() => setDialog({ kind: "cancel" })} /> : null}
      {suggestion && suggestion.status !== "rejected" ? (
        <ul className="suggestions">
          <StoryboardSuggestion suggestion={suggestion} run={row} onDecide={run.decide} onAccepted={found} askBeforeRejecting={(go) => setDialog({ kind: "reject", go })} />
        </ul>
      ) : null}
      {auto && autoState.phase === "working" ? <p role="status" className="acct-note" data-testid="make-auto-status">Making the tour from the plan...</p> : null}
      {autoState.phase === "failed" ? <p role="alert" className="auth-message auth-message--error">{autoState.message}</p> : null}
      {!active && (!suggestion || suggestion.status === "rejected") ? (
        <p>
          <Link to={briefHref} className="auth-button auth-button--primary">
            Start again
          </Link>
        </p>
      ) : null}
      <p className="acct-note">
        <Link to={withReturn(`/agent-runs/${jobId}`, here)}>See every step the helper took</Link>
      </p>
    </section>
  );

  const voiceView = (
    <section aria-labelledby="make-voice-title" className="make__panel" data-testid="make-voice">
      <h2 id="make-voice-title">Your voice</h2>
      <p>Each scene has the words to say. Record them in your own voice, one scene at a time, or let an AI voice read them. A scene you skip plays as a card for the time shown, with no sound.</p>
      <p role="status" data-testid="make-voice-summary">
        {scenes.status === "loading" ? "Loading the scenes..." : scenes.status === "error" ? "The scenes didn't load. Reload the page." : voiceSummary(recorded, list.length)}
      </p>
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
            <Link to={toStudio(`/tours/${tourId}?record=${scene.key}`)} className="auth-button auth-button--ghost" aria-label={`${scene.recorded ? "Record again" : "Record"} scene ${scene.number}, ${scene.title}`}>
              {scene.recorded ? "Record again" : "Record"}
            </Link>
          </li>
        ))}
      </ol>
      {next ? (
        <p>
          <Link to={toStudio(`/tours/${tourId}?record=${next.key}`)} className="auth-button auth-button--primary">
            Record scene {next.number}
          </Link>
        </p>
      ) : null}
    </section>
  );

  const shareView = (
    <>
      {everyScene ? (
        <div className="make__ready" data-testid="make-ready">
          <Bot mood="idle" kind="clover" size={56} label="The helper" />
          <h3>Your video is ready</h3>
          <p>
            {voiced} {voiced === 1 ? "scene is" : "scenes are"} read by an AI voice, and the video says so. Watch it, and open the editor only if something needs to change.
          </p>
          <p className="make__links">
            <Link to={toStudio(`/tours/${tourId}/preview`)} className="auth-button auth-button--primary">
              Watch it
            </Link>
            <Link to={toStudio(`/tours/${tourId}`)} className="auth-button auth-button--ghost">
              Edit it
            </Link>
            <Link to={toStudio(`/tours/${tourId}?panel=publish`)} className="auth-button auth-button--ghost">
              Publish a link
            </Link>
          </p>
        </div>
      ) : null}
      <section aria-labelledby="make-share-title" className="make__panel" data-testid="make-share">
        <h2 id="make-share-title">Watch it and share it</h2>
        <p className="make__links">
          <Link to={toStudio(`/tours/${tourId}/preview`)} className="auth-button auth-button--ghost">
            Preview the tour
          </Link>
          <Link to={toStudio(`/tours/${tourId}?export=1`)} className="auth-button auth-button--ghost" data-testid="make-export">
            Export as MP4
          </Link>
          <Link to={toStudio(`/tours/${tourId}`)} className="auth-button auth-button--ghost">
            Edit it in the studio
          </Link>
          <Link to={toStudio(`/tours/${tourId}?panel=publish`)} className="auth-button auth-button--primary">
            Publish a link
          </Link>
        </p>
        <p className="acct-note">
          Export as MP4 draws the video on our server, frame by frame, with its voice, and gives you one file to download. It shares the tour by link first, because the file is drawn from the published page. Music and a choice of blend between scenes are options of the command line tool: publish the tour, then run <code>npm run export-tour -w backend -- &lt;the link&gt; --out video.mp4</code> on your own computer (it needs Chrome and ffmpeg), with <code>--transition fade</code> and <code>--music song.mp3</code> (a file you have the right to use).
        </p>
      </section>
    </>
  );

  return (
    <div className="make" data-step={progress.current} data-shown={step}>
      <PageTrail items={[{ label: "Make a video", to: "/make" }, { label: STEP_TITLES[step] }]} fallback={{ to: "/make", label: "Back to the brief" }} />
      <Stepper steps={progress.steps} jobId={jobId} auto={auto} shown={step} can={can} briefHref={briefHref} />
      {row ? <p className="acct-note" data-testid="make-brief">Your brief: {row.goal}</p> : null}
      {step === "plan" ? planView : step === "voice" ? voiceView : shareView}
      <StepNav jobId={jobId} auto={auto} step={step} can={can} briefHref={briefHref} />
      {dialog?.kind === "cancel" ? (
        <CancelDialog
          busy={cancelling}
          onKeep={() => setDialog(null)}
          onStop={async () => {
            setCancelling(true);
            await run.cancel();
            setCancelling(false);
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === "reject" ? (
        <RejectDialog
          onKeep={() => setDialog(null)}
          onReject={async () => {
            const go = dialog.go;
            setDialog(null);
            await go();
          }}
        />
      ) : null}
      {readyOpen && tourId ? <ReadyDialog tourId={tourId} voices={voiced} watch={toStudio(`/tours/${tourId}/preview`)} edit={toStudio(`/tours/${tourId}`)} publish={toStudio(`/tours/${tourId}?panel=publish`)} onClose={closeReady} /> : null}
    </div>
  );
}

export default function MakeVideoPage() {
  const { jobId } = useParams();
  return (
    <AccountLayout title="Make a video" intro="Say what the video is for. A helper plans it from your code and writes the words. You review the plan, record your voice, and share it.">
      {() =>
        jobId ? (
          <RunFlow jobId={jobId} />
        ) : (
          <>
            {new URLSearchParams(window.location.search).get("first") === "1" ? null : <ModeChoice current="make" />}
            <StartForm />
          </>
        )
      }
    </AccountLayout>
  );
}
