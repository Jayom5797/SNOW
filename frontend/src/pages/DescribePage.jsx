import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import AgentProgress from "../components/agents/AgentProgress.jsx";
import VoiceChoice from "../components/make/VoiceChoice.jsx";
import PageTrail from "../components/nav/PageTrail.jsx";
import StylePicker, { styleReady } from "../components/styles/StylePicker.jsx";
import VideoPreview from "../components/studio/VideoPreview.jsx";
import Orb from "../components/ui/Orb.jsx";
import { Beam } from "../components/fx/fx.jsx";
import useAgentRun from "../hooks/useAgentRun.js";
import useFilmBuilder from "../hooks/useFilmBuilder.js";
import useTourPlayback from "../hooks/useTourPlayback.js";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";
import { FILM_LENGTHS, PROMPT_IDEAS, PROMPT_MAX, contentOf, planFromProposal, recallFilm, rememberFilm, startDirect, totalSeconds, whyNotFilm, whyNotPrompt } from "../lib/describe.js";
import { ensureWorkspace, withoutWorkspace } from "../lib/workspace.js";
import { attachPictures } from "../lib/filmPictures.js";
import ModeChoice from "../components/make/ModeChoice.jsx";
import { STYLES } from "../../../shared/styles.js";
import { TOUR_LIMITS } from "../../../shared/tour-schema.js";
import "../styles/describe.css";

// One page, one flow: the idea is written here, the film is made and plays here, and "Edit" opens the editor. Nothing has to be confirmed in between.

// The idea: what the film is about, how long, and how it should look. No repository is needed.
function IdeaForm() {
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState("");
  const [seconds, setSeconds] = useState(null);
  const [style, setStyle] = useState({ id: "auto" });
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A repository is optional: with one, the director reads its README and file list and makes the film about the project.
  const [repositories, setRepositories] = useState([]);
  const [repositoryId, setRepositoryId] = useState("");
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await backend.from("repositories").select("id,github_owner,github_name,snapshots(status)").order("created_at", { ascending: false }).limit(200);
      if (cancelled || result.error) return;
      setRepositories(withoutWorkspace(result.data).filter((repository) => repository.snapshots?.some((snapshot) => snapshot.status === "ready")));
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const why = whyNotPrompt(prompt);
  async function submit(event) {
    event.preventDefault();
    if (why || busy || !styleReady(style)) return;
    setBusy(true);
    setError("");
    const workspace = await ensureWorkspace();
    if (!workspace.ok) {
      setBusy(false);
      return setError(workspace.message);
    }
    const started = await startDirect(apiFetch, { repositoryId: repositoryId || workspace.repositoryId, prompt, seconds, style });
    setBusy(false);
    if (!started.ok) return setError(started.message);
    navigate(`/describe/${started.id}`);
    return undefined;
  }
  return (
    <div className="make" data-testid="describe-idea">
      <ModeChoice current="describe" />
      <form className="make__form" onSubmit={submit} data-testid="describe-form">
        <div className="auth-field">
          <label htmlFor="describe-prompt">What is the film about?</label>
          <Beam active={typing || busy} strength={0.7}>
            <div className="make__prompt">
              <textarea id="describe-prompt" rows={7} maxLength={PROMPT_MAX} value={prompt} onChange={(event) => setPrompt(event.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} placeholder="Tell it as you would to a friend: the subject, who it is for, how it should feel, and any figures or facts it must use. The film only uses figures you write here." disabled={busy} aria-describedby="describe-count" />
              <span className="acct-note" id="describe-count">
                {prompt.length} of {PROMPT_MAX}
              </span>
            </div>
          </Beam>
          <div className="make-ideas" role="group" aria-label="Start from an idea">
            <span className="acct-note">Start from an idea:</span>
            {PROMPT_IDEAS.map((idea) => (
              <button key={idea.id} type="button" className="make-idea" onClick={() => setPrompt(idea.text)} disabled={busy}>
                {idea.label}
              </button>
            ))}
          </div>
        </div>
        {repositories.length ? (
          <div className="auth-field">
            <label htmlFor="describe-repository">Base it on a repository you imported (optional)</label>
            <select id="describe-repository" value={repositoryId} onChange={(event) => setRepositoryId(event.target.value)} disabled={busy} data-testid="describe-repository">
              <option value="">No, only my words</option>
              {repositories.map((repository) => (
                <option key={repository.id} value={repository.id}>
                  {repository.github_owner}/{repository.github_name}
                </option>
              ))}
            </select>
            <span className="acct-note">The director reads its README and file list. Wording and figures written there can be used; nothing else is invented.</span>
          </div>
        ) : null}
        <div className="auth-field">
          <label htmlFor="describe-length">How long should it be?</label>
          <select id="describe-length" value={seconds ?? ""} onChange={(event) => setSeconds(event.target.value ? Number(event.target.value) : null)} disabled={busy}>
            {FILM_LENGTHS.map((item) => (
              <option key={item.label} value={item.seconds ?? ""}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <StylePicker value={style} onChange={setStyle} disabled={busy} />
        <p className="acct-note">The director reads what you wrote, decides how many scenes it needs, designs the look from your idea unless you pick one, and the film is made right here. Nothing needs a GitHub repository.</p>
        {error ? (
          <p className="auth-message auth-message--error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="auth-button auth-button--primary" disabled={busy || Boolean(why) || !styleReady(style)} data-testid="describe-start">
          {busy ? "Starting..." : "Tell my story"}
        </button>
        {why && prompt.length > 0 ? <p className="acct-note">{why}</p> : null}
      </form>
    </div>
  );
}

// The film so far. Finished scenes play; the others are still being written. It is read from the saved tour, so it is right after a reload.
export function FilmPlayer({ tourId, finished }) {
  const playback = useTourPlayback(tourId);
  const scenes = useMemo(() => (playback.scenes ?? []).filter((scene) => scene.composition), [playback.scenes]);
  if (playback.status === "loading") return <p role="status">Loading the film...</p>;
  if (playback.status !== "ready" || scenes.length === 0) return <p className="acct-note" role="status">The first scene is being written. It appears here as soon as it is done.</p>;
  return <VideoPreview title={playback.title} scenes={scenes} transition={playback.transition} captionStyle={playback.captionStyle} style={playback.style} autoPlay={finished} posterSeconds={2.5} />;
}

// The whole making: the scenes are written three at a time, each is added to the film as it is done, and the film plays here.
function FilmView({ saved, plan }) {
  const builder = useFilmBuilder({ tourId: saved.tourId, count: saved.count });
  const [scenes, setScenes] = useState([]);
  const readScenes = useCallback(async () => {
    const draft = await backend.from("tour_drafts").select("content").eq("tour_id", saved.tourId).maybeSingle();
    if (!draft.data) return;
    setScenes((draft.data.content.scenes ?? []).map((scene, index) => ({ key: scene.key, number: index + 1, title: scene.title, script: scene.notes ?? "", recorded: Boolean(scene.recording) })));
  }, [saved.tourId]);
  useEffect(() => {
    if (builder.finished) readScenes();
  }, [builder.finished, readScenes]);
  const done = builder.finished && builder.failed === 0;
  const style = plan?.style ? (plan.style.id === "custom" ? plan.style.name : STYLES[plan.style.id]?.name) : null;
  return (
    <div className="film" data-testid="describe-film">
      <div className="film__bar">
        <p role="status" aria-live="polite" data-testid="film-status" className="film__status">
          {builder.finished ? (done ? `"${saved.title}" is ready.` : `${builder.failed} ${builder.failed === 1 ? "scene" : "scenes"} could not be written. Try them again below, or edit what is there.`) : `Making "${saved.title}": ${builder.ready} of ${saved.count} scenes done.`}
        </p>
        {builder.finished ? null : <Orb size={20} label="Writing the scenes" />}
        {builder.finished && builder.ready > 0 ? (
          <Link className="auth-button auth-button--primary" to={`/tours/${saved.tourId}`} data-testid="film-open">
            Make it sound like you
          </Link>
        ) : null}
      </div>
      {style ? (
        <p className="acct-note" data-testid="film-look">
          Look: {style}.{plan.style.why ? ` ${plan.style.why}` : ""}
        </p>
      ) : null}
      <FilmPlayer key={builder.finished ? "done" : builder.ready} tourId={saved.tourId} finished={done} />
      <ol className="film-dots" aria-label="Scenes">
        {builder.states.map((state, index) => (
          <li key={index} className={`film-dot film-dot--${state.status}`} data-testid="film-scene" data-status={state.status}>
            <span className="film-dot__n" aria-hidden="true">{index + 1}</span>
            <span className="visually-hidden">Scene {index + 1}: {state.status === "ready" ? "done" : state.status === "writing" ? "being written" : state.status === "failed" ? "could not be written" : "waiting"}</span>
          </li>
        ))}
      </ol>
      {builder.states.some((state) => state.status === "failed") ? (
        <ul className="film-failed">
          {builder.states.map((state, index) =>
            state.status === "failed" ? (
              <li key={index}>
                <span>
                  <strong>Scene {index + 1}.</strong> <span className="acct-note">{state.message}</span>
                </span>
                <button type="button" className="auth-button auth-button--ghost" onClick={() => builder.retry(index)}>
                  Try scene {index + 1} again
                </button>
              </li>
            ) : null,
          )}
        </ul>
      ) : null}
      {plan ? (
        <details className="film-plan">
          <summary>What the director planned ({plan.scenes.length} scenes, about {totalSeconds(plan)} seconds)</summary>
          <ol>
            {plan.scenes.map((scene, index) => (
              <li key={index}>
                <strong>{scene.facts?.title}</strong>
                <br />
                <span className="acct-note">{scene.narration}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {builder.finished && builder.ready > 0 ? <VoiceChoice tourId={saved.tourId} scenes={scenes} onChanged={readScenes} autoStart={false} /> : null}
    </div>
  );
}

// The director's work, then straight into the film: the plan is made into a tour as soon as it arrives.
function RunView({ jobId }) {
  const run = useAgentRun(jobId);
  const [saved, setSaved] = useState(() => recallFilm(jobId));
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const started = useRef(false);
  const suggestion = run.suggestions.find((item) => item.proposal?.kind === "treatment") ?? null;
  const row = run.run;
  const job = run.job;
  const active = job && ["queued", "running"].includes(job.status);

  const make = useCallback(
    async (made) => {
      const why = whyNotFilm(made);
      if (why) return setError(why);
      const tour = await backend.rpc("create_tour", { p_repository_id: row.repository_id, p_title: made.title.trim().slice(0, TOUR_LIMITS.titleLength) });
      if (tour.error) return setError(/too_many_tours|at most/i.test(String(tour.error.message)) ? "You have reached the limit of tours. Delete one you don't use." : "The tour couldn't be created. Check your connection and try again.");
      const tourId = tour.data;
      const draft = await backend.from("tour_drafts").select("id,revision").eq("tour_id", tourId).maybeSingle();
      const { content: filmContent } = await attachPictures(contentOf(made), { tourId, snapshotId: row.snapshot_id, apiFetch });
      const written = draft.data ? await backend.from("tour_drafts").update({ content: filmContent }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle() : null;
      if (!written?.data) return setError("The tour was created, but its scenes couldn't be laid out. Open it from your tours, or try again.");
      const memory = { tourId, count: made.scenes.length, title: made.title, plan: made };
      rememberFilm(jobId, memory);
      if (suggestion) await run.decide(suggestion.id, "accepted");
      return setSaved(memory);
    },
    [jobId, row?.repository_id, run, suggestion],
  );
  // The plan is made into a film by itself, once, as soon as it arrives.
  useEffect(() => {
    if (!suggestion || saved || started.current || !row) return;
    started.current = true;
    const made = planFromProposal(suggestion.proposal);
    setPlan(made);
    make(made);
  }, [suggestion, saved, row, make]);

  if (saved) return <FilmView saved={saved} plan={saved.plan ?? plan} />;
  if (run.status === "loading") return <p className="acct-notice" role="status">Loading...</p>;
  if (run.status === "missing") {
    return (
      <div className="acct-notice" role="alert">
        <p>That run wasn't found.</p>
        <Link to="/describe">Start a new film</Link>
      </div>
    );
  }
  const stopped = !active && !suggestion;
  return (
    <div className="make" data-testid="describe-run">
      {row ? <p className="acct-note" data-testid="describe-echo">Your idea: {row.goal}</p> : null}
      <p role="status" aria-live="polite" data-testid="describe-status" className={active ? "visually-hidden" : undefined}>
        {active ? `The director is planning the film${job.message ? `: ${job.message}` : ""}.` : job?.status === "cancelled" ? "You cancelled this film." : job?.status === "failed" ? `The director could not finish. ${job.error ?? ""}` : stopped ? `The director stopped before it had a plan. ${row?.error ?? ""} Start again, with a little more detail.` : "Making the film..."}
      </p>
      {active ? <AgentProgress job={job} run={row} steps={run.steps} cancelling={cancelling} noun="plan" onCancel={async () => { setCancelling(true); await run.cancel(); setCancelling(false); }} /> : null}
      {stopped ? (
        <p>
          <Link to="/describe" className="auth-button auth-button--primary" data-testid="describe-again">
            Start again
          </Link>
        </p>
      ) : null}
      {error ? (
        <p className="auth-message auth-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default function DescribePage() {
  const { jobId } = useParams();
  const saved = useMemo(() => (jobId ? recallFilm(jobId) : null), [jobId]);
  return (
    <AccountLayout title="From an idea" intro="Write what the film is about. It is made and plays right here. Press Edit to change it. No GitHub repository needed.">
      {() => (
        <>
          <PageTrail items={[{ label: "From an idea", to: "/describe" }, ...(jobId ? [{ label: saved?.tourId ? "Film" : "Making it" }] : [])]} fallback={{ to: "/dashboard", label: "Back to the dashboard" }} />
          {jobId ? <RunView jobId={jobId} /> : <IdeaForm />}
        </>
      )}
    </AccountLayout>
  );
}
