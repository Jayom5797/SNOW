// "Tell my story": the creator answers a few questions one at a time, reads and changes the script (every line shows where it came from),
// records it in their own voice (an AI voice is the fallback), and the video is made from that. The rules are in shared/story.js.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import AgentProgress from "../components/agents/AgentProgress.jsx";
import VoiceChoice from "../components/make/VoiceChoice.jsx";
import useAgentRun from "../hooks/useAgentRun.js";
import useFilmBuilder from "../hooks/useFilmBuilder.js";
import { FilmPlayer } from "./DescribePage.jsx";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";
import { fetchHistory, journeyFrom } from "../lib/journey.js";
import { addImageLayer } from "../lib/layers.js";
import { uploadPicture } from "../lib/pictures.js";
import { changeAnswer, clearStory, editLine, emptyStory, linesToSay, loadStory, nextAsk, reply, saveStory, skip } from "../lib/storyDraft.js";
import { ensureWorkspace, withoutWorkspace } from "../lib/workspace.js";
import { AUDIENCES, QUESTIONS, VIBES, cleanSignature, contentOfStory, missingAnswers } from "../../../shared/story.js";
import { TOUR_LIMITS } from "../../../shared/tour-schema.js";
import "../styles/describe.css";
import "../styles/story.css";

function Project({ story, update }) {
  const [state, setState] = useState({ status: "loading", list: [] });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await backend.from("repositories").select("id,github_owner,github_name,snapshots(status)").order("created_at", { ascending: false }).limit(200);
      if (cancelled) return;
      if (result.error) return setState({ status: "error", list: [] });
      setState({ status: "ready", list: withoutWorkspace(result.data).filter((item) => item.snapshots?.some((snapshot) => snapshot.status === "ready")) });
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <section className="story-step" aria-labelledby="story-project">
      <h2 id="story-project">What did you build?</h2>
      {state.status === "loading" ? <p role="status">Loading your projects...</p> : null}
      {state.status === "error" ? (
        <p className="auth-message auth-message--error" role="alert">
          Your projects didn't load. Reload the page.
        </p>
      ) : null}
      {state.status === "ready" ? (
        <div className="auth-field">
          <label htmlFor="story-repository">Your project</label>
          <select id="story-repository" value={story.repositoryId} onChange={(event) => update({ ...story, repositoryId: event.target.value, journey: [], lines: null, jobId: null })}>
            <option value="">Choose a project</option>
            {state.list.map((item) => (
              <option key={item.id} value={item.id}>
                {item.github_owner}/{item.github_name}
              </option>
            ))}
            <option value="none">Something with no code on GitHub</option>
          </select>
          <span className="acct-note">
            Not in the list? <Link to="/dashboard">Add your project</Link> first, then come back. Your answers are kept.
          </span>
        </div>
      ) : null}
    </section>
  );
}

function Chat({ story, update }) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(null);
  const ask = nextAsk(story);
  const answered = QUESTIONS.filter((question) => story.answers[question.id]);
  function send(event) {
    event.preventDefault();
    if (!text.trim()) return;
    update(reply(story, ask, text));
    setText("");
  }
  return (
    <section className="story-step" aria-labelledby="story-chat">
      <h2 id="story-chat">Your story</h2>
      <p className="acct-note">One question at a time. Answer the way you would tell a friend. Nothing is added that you did not say.</p>
      <ol className="story-chat">
        {answered.map((question) => (
          <li key={question.id}>
            <p className="story-chat__q">{question.text}</p>
            {editing === question.id ? (
              <textarea
                aria-label={`Change your answer: ${question.text}`}
                rows={3}
                maxLength={600}
                defaultValue={story.answers[question.id]}
                autoFocus
                onBlur={(event) => {
                  update(changeAnswer(story, question.id, event.target.value));
                  setEditing(null);
                }}
              />
            ) : (
              <p className="story-chat__a">
                {story.answers[question.id]}{" "}
                <button type="button" className="acct-textbutton" onClick={() => setEditing(question.id)} aria-label={`Change your answer to: ${question.text}`}>
                  Change
                </button>
              </p>
            )}
          </li>
        ))}
      </ol>
      {ask ? (
        <form onSubmit={send} className="story-ask" data-testid="story-ask">
          <label htmlFor="story-answer">{ask.followUp ?? ask.question.text}</label>
          <textarea id="story-answer" rows={3} maxLength={600} value={text} onChange={(event) => setText(event.target.value)} placeholder={ask.followUp ? "" : (ask.question.hint ?? "")} />
          <div className="story-row">
            <button type="submit" className="auth-button auth-button--primary" disabled={!text.trim()}>
              Answer
            </button>
            {ask.followUp || ask.question.optional ? (
              <button
                type="button"
                className="auth-button auth-button--ghost"
                onClick={() => {
                  update(skip(story, ask));
                  setText("");
                }}
              >
                {ask.followUp ? "That's enough" : "Skip"}
              </button>
            ) : null}
          </div>
        </form>
      ) : (
        <p role="status">That is everything. Now choose who it is for.</p>
      )}
    </section>
  );
}

function Look({ story, update, repository }) {
  const [history, setHistory] = useState({ status: "idle", message: "" });
  const sign = (key, value) => update({ ...story, signature: { ...story.signature, [key]: value } });
  async function addJourney() {
    setHistory({ status: "loading", message: "" });
    try {
      const sentences = journeyFrom(await fetchHistory(repository.github_owner, repository.github_name));
      if (sentences.length < 2) return setHistory({ status: "idle", message: "The history is too short to tell a journey." });
      update({ ...story, journey: sentences });
      return setHistory({ status: "idle", message: "" });
    } catch (error) {
      return setHistory({ status: "idle", message: error.message });
    }
  }
  return (
    <section className="story-step" aria-labelledby="story-look">
      <h2 id="story-look">Who is it for, and how should it feel?</h2>
      <fieldset className="story-choices">
        <legend>Audience (the facts stay the same)</legend>
        {Object.entries(AUDIENCES).map(([id, item]) => (
          <label key={id}>
            <input type="radio" name="audience" checked={story.audience === id} onChange={() => update({ ...story, audience: id, lines: null, jobId: null })} /> {item.label}
          </label>
        ))}
      </fieldset>
      <fieldset className="story-choices">
        <legend>Vibe (colours, pacing and music)</legend>
        {Object.entries(VIBES).map(([id, item]) => (
          <label key={id}>
            <input type="radio" name="vibe" checked={story.vibe === id} onChange={() => update({ ...story, vibe: id })} /> <strong>{item.label}</strong> <span className="acct-note">{item.about}</span>
          </label>
        ))}
      </fieldset>
      <label className="story-check">
        <input type="checkbox" checked={story.plain} onChange={(event) => update({ ...story, plain: event.target.checked })} /> Plain words (for example "queue" becomes "waiting line for jobs")
      </label>
      <fieldset className="story-sign">
        <legend>Sign the ending</legend>
        <div className="auth-field">
          <label htmlFor="sign-name">Your name</label>
          <input id="sign-name" type="text" maxLength={60} value={story.signature.name} onChange={(event) => sign("name", event.target.value)} />
        </div>
        <div className="auth-field">
          <label htmlFor="sign-line">One line in your words</label>
          <input id="sign-line" type="text" maxLength={120} value={story.signature.line} onChange={(event) => sign("line", event.target.value)} />
        </div>
        <div className="auth-field">
          <label htmlFor="sign-link">A link (https)</label>
          <input id="sign-link" type="url" maxLength={200} value={story.signature.link} onChange={(event) => sign("link", event.target.value)} placeholder="https://" />
        </div>
        <span className="acct-note">You can add your photo on the next step.</span>
      </fieldset>
      {repository ? (
        <div className="story-journey">
          {story.journey.length ? (
            <>
              <p>From your commit history:</p>
              <ul>
                {story.journey.map((sentence) => (
                  <li key={sentence}>{sentence}</li>
                ))}
              </ul>
              <button type="button" className="acct-textbutton" onClick={() => update({ ...story, journey: [] })}>
                Leave the journey out
              </button>
            </>
          ) : (
            <button type="button" className="auth-button auth-button--ghost" onClick={addJourney} disabled={history.status === "loading"}>
              {history.status === "loading" ? "Reading your history..." : "Add the journey from my commits"}
            </button>
          )}
          {history.message ? (
            <p className="acct-note" role="status">
              {history.message}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

const sourceText = (source) => {
  if (source.kind === "answer") return `From your answer to "${QUESTIONS.find((question) => question.id === source.id)?.text ?? source.id}"`;
  if (source.kind === "code") return `Checked against ${source.path}, lines ${source.start_line} to ${source.end_line}`;
  return "Written by you";
};

function ScriptRun({ story, update, jobId }) {
  const run = useAgentRun(jobId);
  const suggestion = run.suggestions.find((item) => item.proposal?.kind === "story-script");
  useEffect(() => {
    if (suggestion && !story.lines) update({ ...story, lines: suggestion.proposal.lines });
  }, [suggestion, story, update]);
  const job = run.job;
  if (job && ["queued", "running"].includes(job.status)) return <AgentProgress job={job} steps={run.steps} onCancel={run.cancel} />;
  const problem = job?.status === "failed" ? job.error : run.run?.status === "stopped" ? run.run.error : null;
  return problem ? (
    <p className="auth-message auth-message--error" role="alert">
      {problem}
    </p>
  ) : null;
}

function Script({ story, update, onApprove, approving }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = Boolean(story.repositoryId) && missingAnswers(story.answers).length === 0;
  async function write() {
    setError("");
    setBusy(true);
    let repositoryId = story.repositoryId;
    if (repositoryId === "none") {
      const workspace = await ensureWorkspace();
      if (!workspace.ok) {
        setBusy(false);
        return setError(workspace.message);
      }
      repositoryId = workspace.repositoryId;
    }
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "story", repositoryId, goal: "Write the script of my story", story: { answers: story.answers, audience: story.audience } } });
    setBusy(false);
    if (!answer.ok) return setError(answer.data?.error ?? "The script couldn't be started. Try again.");
    return update({ ...story, jobId: answer.data.id, lines: null });
  }
  const said = linesToSay(story);
  return (
    <section className="story-step" aria-labelledby="story-script">
      <h2 id="story-script">Your script</h2>
      {!ready ? <p className="acct-note">{story.repositoryId ? "Answer the questions above first." : "Choose your project first."}</p> : null}
      {story.jobId && !story.lines ? <ScriptRun key={story.jobId} story={story} update={update} jobId={story.jobId} /> : null}
      {story.lines ? (
        <>
          <p className="acct-note">Read every line. Change anything that does not sound like you, or delete it by emptying it.</p>
          <ol className="story-lines" data-testid="story-lines">
            {story.lines.map((line, index) => (
              <li key={index}>
                <textarea aria-label={`Line ${index + 1}`} rows={2} maxLength={220} value={line.text} onChange={(event) => update({ ...story, lines: editLine(story.lines, index, event.target.value) })} />
                <span className="acct-note">{sourceText(line.source)}</span>
              </li>
            ))}
          </ol>
          {story.plain ? (
            <details>
              <summary>As it will be said, in plain words</summary>
              <ol>
                {said.map((line, index) => (
                  <li key={index}>{line.text}</li>
                ))}
              </ol>
            </details>
          ) : null}
        </>
      ) : null}
      {error ? (
        <p className="auth-message auth-message--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="story-row">
        <button type="button" className={`auth-button ${story.lines ? "auth-button--ghost" : "auth-button--primary"}`} onClick={write} disabled={!ready || busy}>
          {busy ? "Starting..." : story.lines ? "Write it again" : "Write my script"}
        </button>
        {story.lines ? (
          <button type="button" className="auth-button auth-button--primary" onClick={onApprove} disabled={approving || said.length < 3}>
            {approving ? "Saving..." : "This is my story"}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function SceneRow({ tourId, scene, number, onChanged }) {
  const [message, setMessage] = useState("");
  async function addPicture(file) {
    setMessage("Adding the picture...");
    const up = await uploadPicture({ tourId, sceneKey: scene.key, file });
    if (!up.ok) return setMessage(up.message);
    const draft = await backend.from("tour_drafts").select("id,revision,content").eq("tour_id", tourId).maybeSingle();
    if (!draft.data) return setMessage("The video couldn't be read. Try again.");
    const content = draft.data.content;
    const scenes = content.scenes.map((item) => {
      if (item.key !== scene.key) return item;
      const { composition: _old, ...rest } = addImageLayer(item, { asset: up.id, alt: `A picture for ${item.title}` }).scene;
      return { ...rest, plan: { ...rest.plan, picture: { path: file.name.slice(0, 200), asset: up.id } } };
    });
    const saved = await backend.from("tour_drafts").update({ content: { ...content, scenes } }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle();
    if (!saved.data) return setMessage("The video changed while the picture was added. Try again.");
    setMessage("Picture added.");
    return onChanged();
  }
  return (
    <li className="story-scene">
      <strong>
        {number}. {scene.title}
      </strong>
      <p>{scene.notes}</p>
      <div className="story-row">
        <Link className="auth-button auth-button--primary" to={`/tours/${tourId}?record=${scene.key}&from=%2Fstory`}>
          {scene.recording ? "Record again" : "Tell it yourself"}
        </Link>
        {scene.recording ? <span className="acct-note">Recorded</span> : null}
        <label className="story-file">
          {scene.title === "Made by" ? "Add your photo" : "Add a screenshot or sketch"}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => event.target.files[0] && addPicture(event.target.files[0])} />
        </label>
        {scene.plan?.picture ? <span className="acct-note">Has a picture</span> : null}
      </div>
      {message ? (
        <p className="acct-note" role="status">
          {message}
        </p>
      ) : null}
    </li>
  );
}

function Film({ tourId, count }) {
  const builder = useFilmBuilder({ tourId, count });
  return (
    <div data-testid="story-film">
      <p role="status">
        {builder.finished ? (builder.failed ? `${builder.failed} ${builder.failed === 1 ? "scene" : "scenes"} could not be drawn.` : "Your video is ready.") : `Drawing your scenes: ${builder.ready} of ${count} done.`}
      </p>
      <FilmPlayer key={builder.finished ? "done" : builder.ready} tourId={tourId} finished={builder.finished && builder.failed === 0} />
      {builder.states.map((state, index) =>
        state.status === "failed" ? (
          <button key={index} type="button" className="auth-button auth-button--ghost" onClick={() => builder.retry(index)}>
            Try scene {index + 1} again
          </button>
        ) : null,
      )}
      {builder.finished && builder.ready > 0 ? (
        <div className="story-row">
          <Link className="auth-button auth-button--ghost" to={`/tours/${tourId}?from=%2Fstory`}>
            Make it sound like you
          </Link>
          <Link className="auth-button auth-button--primary" to={`/tours/${tourId}?panel=publish&from=%2Fstory`}>
            Share your story
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function Voice({ story }) {
  const [scenes, setScenes] = useState([]);
  const [making, setMaking] = useState(false);
  const read = useCallback(async () => {
    const draft = await backend.from("tour_drafts").select("content").eq("tour_id", story.tourId).maybeSingle();
    if (draft.data) setScenes(draft.data.content.scenes ?? []);
  }, [story.tourId]);
  useEffect(() => {
    read();
  }, [read]);
  const forVoices = useMemo(() => scenes.map((scene, index) => ({ key: scene.key, number: index + 1, title: scene.title, script: scene.notes ?? "", recorded: Boolean(scene.recording) })), [scenes]);
  return (
    <section className="story-step" aria-labelledby="story-voice">
      <h2 id="story-voice">Your voice</h2>
      <p className="acct-note">Your own voice makes it yours. Record each part first, then make the video, so the pictures move with your words. An AI voice is there if you would rather not.</p>
      <ol className="story-scenes">
        {scenes.map((scene, index) => (
          <SceneRow key={scene.key} tourId={story.tourId} scene={scene} number={index + 1} onChanged={read} />
        ))}
      </ol>
      {forVoices.length ? <VoiceChoice tourId={story.tourId} scenes={forVoices} onChanged={read} autoStart={false} /> : null}
      {making ? (
        <Film tourId={story.tourId} count={scenes.length} />
      ) : (
        <button type="button" className="auth-button auth-button--primary" onClick={() => setMaking(true)} disabled={scenes.length === 0} data-testid="story-make">
          Tell my story
        </button>
      )}
    </section>
  );
}

function Story() {
  const [story, setStory] = useState(() => loadStory());
  const [repository, setRepository] = useState(null);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState("");
  const update = useCallback((next) => {
    saveStory(next);
    setStory(next);
  }, []);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!story.repositoryId || story.repositoryId === "none") return setRepository(null);
      const found = await backend.from("repositories").select("id,github_owner,github_name,snapshots(commit_sha,status,completed_at)").eq("id", story.repositoryId).maybeSingle();
      if (!cancelled) setRepository(found.data ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [story.repositoryId]);

  async function approve() {
    setApproving(true);
    setError("");
    const fail = (message) => {
      setApproving(false);
      setError(message);
    };
    let repositoryId = story.repositoryId;
    if (repositoryId === "none") {
      const workspace = await ensureWorkspace();
      if (!workspace.ok) return fail(workspace.message);
      repositoryId = workspace.repositoryId;
    }
    const commit = [...(repository?.snapshots ?? [])].filter((item) => item.status === "ready").sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)))[0]?.commit_sha;
    const content = contentOfStory({ lines: linesToSay(story), signature: cleanSignature(story.signature), journey: story.journey, vibe: story.vibe, audience: story.audience, repo: repository && commit ? { owner: repository.github_owner, name: repository.github_name, commit } : null });
    const title = `${repository ? repository.github_name : "My project"}: my story`.slice(0, TOUR_LIMITS.titleLength);
    const tour = await backend.rpc("create_tour", { p_repository_id: repositoryId, p_title: title });
    if (tour.error) return fail("The video couldn't be created. You may have reached the limit of videos.");
    const draft = await backend.from("tour_drafts").select("id,revision").eq("tour_id", tour.data).maybeSingle();
    const written = draft.data ? await backend.from("tour_drafts").update({ content }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle() : null;
    if (!written?.data) return fail("The video was created, but your script couldn't be saved. Try again.");
    setApproving(false);
    return update({ ...story, tourId: tour.data });
  }

  function startOver() {
    clearStory();
    setStory(emptyStory());
  }
  return (
    <div className="story">
      {story.tourId ? (
        <Voice story={story} />
      ) : (
        <>
          <Project story={story} update={update} />
          <Chat story={story} update={update} />
          <Look story={story} update={update} repository={repository} />
          <Script story={story} update={update} onApprove={approve} approving={approving} />
        </>
      )}
      {error ? (
        <p className="auth-message auth-message--error" role="alert">
          {error}
        </p>
      ) : null}
      {story.tourId || Object.keys(story.answers).length ? (
        <button type="button" className="acct-textbutton" onClick={startOver}>
          Start a new story
        </button>
      ) : null}
    </div>
  );
}

export default function StoryPage() {
  return (
    <AccountLayout title="Tell my story" intro="You built it. Now tell the story.">
      {() => <Story />}
    </AccountLayout>
  );
}
