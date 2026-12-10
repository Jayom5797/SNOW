import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { TOUR_LIMITS, emptyScene, nextKey } from "../../../shared/tour-schema.js";
import AccountLayout from "../components/account/AccountLayout.jsx";
import useDiagrams, { describeDiagram } from "../hooks/useDiagrams.js";
import DiagramPreview from "../components/tours/DiagramPreview.jsx";
import NextSteps from "../components/tours/NextSteps.jsx";
import useTranscriptWords from "../hooks/useTranscriptWords.js";
import PublishPanel from "../components/tours/PublishPanel.jsx";
import TourTimeline from "../components/tours/TourTimeline.jsx";
import UndoRedo from "../components/tours/UndoRedo.jsx";
import useDraft from "../hooks/useDraft.js";

function SaveStatus({ save, problems, onRetry, onReload }) {
  if (save === "conflict") {
    return (
      <div className="save-status save-status--bad" role="alert">
        <p>This tour was changed in another tab or window, so these edits can't be saved. Reload to see the latest version.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={onReload}>
          Reload the tour
        </button>
      </div>
    );
  }
  if (save === "failed") {
    return (
      <div className="save-status save-status--bad" role="alert">
        <p>Your last change couldn't be saved. It is still on this page.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={onRetry}>
          Try saving again
        </button>
      </div>
    );
  }
  if (save === "invalid") {
    return (
      <div className="save-status save-status--bad" role="alert">
        <p>This tour has a problem, so it isn't being saved:</p>
        <ul>
          {problems.slice(0, 5).map((problem) => (
            <li key={`${problem.path}-${problem.message}`}>{problem.message}</li>
          ))}
        </ul>
      </div>
    );
  }
  const text = save === "saving" ? "Saving…" : save === "dirty" ? "Unsaved changes" : "All changes saved";
  return (
    <p className="save-status" role="status">
      {text}
    </p>
  );
}

function SceneRow({ tourId, scene, diagram, index, count, selected, onSelect, onRename, onMove, onDelete, inputRef }) {
  const [confirming, setConfirming] = useState(false);
  const label = scene.title || `Scene ${index + 1}`;

  return (
    <li className="scene-row" data-selected={selected ? "true" : "false"} aria-current={selected ? "true" : undefined} onFocusCapture={onSelect} onClick={onSelect}>
      <span className="scene-row__number" aria-hidden="true">
        {index + 1}
      </span>
      <div className="scene-row__main">
        <label className="visually-hidden" htmlFor={`scene-title-${scene.key}`}>
          Title of scene {index + 1}
        </label>
        <input id={`scene-title-${scene.key}`} ref={inputRef} type="text" value={scene.title} maxLength={TOUR_LIMITS.titleLength} onChange={(event) => onRename(event.target.value)} autoComplete="off" />
        <span className="scene-row__meta">
          {scene.diagram_id ? (diagram ? `Diagram: ${diagram.name} (${describeDiagram(diagram.content)})` : "Diagram not found") : "No diagram yet"}, {scene.recording ? "recorded" : "no recording"}
        </span>
      </div>
      <div className="scene-row__actions">
        <Link to={`/tours/${tourId}/scenes/${scene.key}`} className="auth-button auth-button--ghost" aria-label={`Choose the diagram of ${label}`}>
          Diagram
        </Link>
        <button type="button" className="auth-button auth-button--ghost" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${label} up`}>
          Up
        </button>
        <button type="button" className="auth-button auth-button--ghost" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move ${label} down`}>
          Down
        </button>
        {confirming ? (
          <span className="scene-row__confirm" role="group" aria-label={`Delete ${label}`}>
            <button type="button" className="auth-button auth-button--ghost" onClick={onDelete}>
              Delete scene
            </button>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirming(true)} aria-label={`Delete ${label}`}>
            Delete
          </button>
        )}
      </div>
    </li>
  );
}

// What the selected scene looks like: its diagram, and where to go to change it or record it.
function StageCard({ tourId, scene, index, diagram }) {
  if (!scene) {
    return (
      <div className="stage-card stage-card--empty">
        <p>Add a scene to see it here.</p>
      </div>
    );
  }
  const drawn = diagram && diagram.content.nodes.length > 0;
  return (
    <div className="stage-card" data-testid="studio-stage">
      <div className="stage-card__canvas">
        {drawn ? <DiagramPreview key={`${scene.key}-${diagram.id}`} diagram={diagram.content} label={scene.title || `Scene ${index + 1}`} /> : <p className="stage-card__empty">{scene.diagram_id ? "This diagram has no nodes yet." : "This scene has no diagram yet."}</p>}
      </div>
      <div className="stage-card__bar">
        <strong>
          {index + 1}. {scene.title || "Untitled scene"}
        </strong>
        <span>{scene.recording ? "Recorded" : "Not recorded yet"}</span>
        <Link to={`/tours/${tourId}/scenes/${scene.key}`} className="auth-button auth-button--ghost">
          Open this scene
        </Link>
      </div>
    </div>
  );
}

function Editor({ tourId }) {
  const draft = useDraft(tourId);
  const library = useDiagrams(draft.tour?.repository_id ?? null, Boolean(draft.tour?.repository_id));
  const [name, setName] = useState("");
  const [nameMessage, setNameMessage] = useState({ kind: "info", text: "" });
  const focusKey = useRef(null);
  const inputs = useRef(new Map());
  const addButton = useRef(null);
  const [selectedKey, setSelectedKey] = useState(null);
  const chosen = draft.content?.scenes.find((scene) => scene.key === selectedKey) ?? draft.content?.scenes[0] ?? null;
  const words = useTranscriptWords(chosen?.recording?.id ?? null);

  useEffect(() => {
    if (draft.tour) setName(draft.tour.title);
  }, [draft.tour?.title]);

  // After adding a scene, put the cursor in its title so it can be named at once.
  useEffect(() => {
    if (focusKey.current && inputs.current.get(focusKey.current)) {
      inputs.current.get(focusKey.current).focus();
      inputs.current.get(focusKey.current).select();
      focusKey.current = null;
    }
  });

  if (draft.status === "loading") return <p className="acct-notice" role="status">Loading the tour…</p>;
  if (draft.status === "missing") {
    return (
      <div className="acct-notice" role="alert">
        <p>That tour wasn't found. It may belong to another account, or it was deleted.</p>
        <Link to="/tours">Back to your tours</Link>
      </div>
    );
  }
  if (draft.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>The tour didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={draft.reload}>
          Try again
        </button>
      </div>
    );
  }

  const { tour, content } = draft;
  const scenes = content.scenes;
  const repository = tour.repository ? `${tour.repository.github_owner}/${tour.repository.github_name}` : "its repository";
  const commit = draft.draft.snapshot?.commit_sha?.slice(0, 7);

  async function saveName(event) {
    event.preventDefault();
    const result = await draft.rename(name);
    setNameMessage(result.ok ? { kind: "info", text: "Name saved." } : { kind: "error", text: result.message });
  }

  function addScene() {
    draft.edit((current) => {
      const key = nextKey("scene", current.scenes.map((scene) => scene.key));
      focusKey.current = key;
      return { ...current, scenes: [...current.scenes, emptyScene(key, `Scene ${current.scenes.length + 1}`)] };
    });
  }

  const changeScene = (key, change, group = null) => draft.edit((current) => ({ ...current, scenes: current.scenes.map((scene) => (scene.key === key ? change(scene) : scene)) }), group);

  function move(key, direction) {
    draft.edit((current) => {
      const index = current.scenes.findIndex((scene) => scene.key === key);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.scenes.length) return current;
      const next = [...current.scenes];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, scenes: next };
    });
  }

  function remove(key) {
    draft.edit((current) => ({ ...current, scenes: current.scenes.filter((scene) => scene.key !== key) }));
    addButton.current?.focus();
  }

  const full = scenes.length >= TOUR_LIMITS.maxScenes;

  const selected = scenes.find((scene) => scene.key === selectedKey) ?? scenes[0] ?? null;
  const selectedDiagram = selected ? (library.diagrams.find((item) => item.id === selected.diagram_id) ?? null) : null;

  return (
    <div className="editor studio">
      <header className="editor__head studio__bar">
        <form className="editor__name" onSubmit={saveName}>
          <label htmlFor="tour-name">Tour name</label>
          <div>
            <input id="tour-name" type="text" value={name} onChange={(event) => { setName(event.target.value); setNameMessage({ kind: "info", text: "" }); }} maxLength={120} autoComplete="off" />
            <button type="submit" className="auth-button auth-button--ghost" disabled={!name.trim() || name.trim() === tour.title}>
              Save name
            </button>
          </div>
          <FormLine message={nameMessage} />
        </form>
        <p className="editor__about">
          On <strong>{repository}</strong>
          {commit ? (
            <>
              , commit <code>{commit}</code>
            </>
          ) : null}
          . Private until you publish it.
        </p>
        <p>
          <Link to={`/tours/${tourId}/preview`} className="auth-button auth-button--ghost">
            Preview the tour
          </Link>
        </p>
        <SaveStatus save={draft.save} problems={draft.problems} onRetry={draft.retry} onReload={draft.reload} />
        <UndoRedo history={draft} />
      </header>

      <div className="studio__main">
        <nav className="studio__rail" aria-label="Editor sections">
          <a href="#scenes-title" className="studio__rail-item" data-current="true">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="5" rx="1.5" /><rect x="3" y="14" width="18" height="5" rx="1.5" /></svg>
            <span>Scene list</span>
          </a>
          <Link to="/diagrams" className="studio__rail-item">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="6" rx="1.5" /><rect x="14" y="15" width="7" height="6" rx="1.5" /><path d="M10 6h4v12" /></svg>
            <span>Diagram library</span>
          </Link>
          <a href="#timeline-title" className="studio__rail-item">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h18M3 16h18" /><rect x="6" y="6" width="8" height="4" rx="1" /><rect x="10" y="14" width="9" height="4" rx="1" /></svg>
            <span>Timeline</span>
          </a>
          <a href="#publish-title" className="studio__rail-item">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3h16v-3" /></svg>
            <span>Publishing</span>
          </a>
        </nav>
      <section className="editor__scenes studio__panel" aria-labelledby="scenes-title">
        <h2 id="scenes-title">Scenes</h2>
        {scenes.length === 0 ? (
          <div className="acct-empty">
            <p>This tour has no scenes yet.</p>
            <p>A scene is one spoken explanation of one part of the code. Add the first one to begin.</p>
          </div>
        ) : (
          <ol className="scene-list">
            {scenes.map((scene, index) => (
              <SceneRow
                key={scene.key}
                tourId={tourId}
                scene={scene}
                diagram={library.diagrams.find((item) => item.id === scene.diagram_id)}
                index={index}
                count={scenes.length}
                selected={selected?.key === scene.key}
                onSelect={() => setSelectedKey(scene.key)}
                inputRef={(element) => (element ? inputs.current.set(scene.key, element) : inputs.current.delete(scene.key))}
                onRename={(title) => changeScene(scene.key, (current) => ({ ...current, title }), `title:${scene.key}`)}
                onMove={(direction) => move(scene.key, direction)}
                onDelete={() => remove(scene.key)}
              />
            ))}
          </ol>
        )}
        <button type="button" ref={addButton} className="auth-button auth-button--primary acct-submit" onClick={addScene} disabled={full || draft.save === "conflict"}>
          Add a scene
        </button>
        {full ? <p className="acct-note">A tour can have up to {TOUR_LIMITS.maxScenes} scenes.</p> : null}
      </section>

        <section className="studio__stage" aria-label="The selected scene">
          <StageCard tourId={tourId} scene={selected} index={selected ? scenes.indexOf(selected) : -1} diagram={selectedDiagram} />
        </section>
        <aside className="studio__assistant" aria-label="Suggestions">
          <NextSteps tourId={tourId} repositoryId={tour.repository_id} scene={selected} diagram={selectedDiagram} words={words.words} wordsStatus={words.status} edit={draft.edit} disabled={draft.save === "conflict"} />
        </aside>
      </div>

      {scenes.length > 0 ? (
        <section className="editor__timeline studio__timeline" aria-labelledby="timeline-title">
          <h2 id="timeline-title">Timeline</h2>
          <TourTimeline scenes={scenes} edit={draft.edit} disabled={draft.save === "conflict"} selectedKey={selected?.key ?? null} onSelect={setSelectedKey} diagrams={library.diagrams} />
        </section>
      ) : null}

      <section className="editor__publish" aria-labelledby="publish-title">
        <h2 id="publish-title">Publish</h2>
        <PublishPanel tourId={tourId} content={content} pinnedSnapshotId={draft.draft.snapshot_id} saveState={draft.save} />
      </section>
    </div>
  );
}

function FormLine({ message }) {
  if (!message.text) return null;
  return (
    <p className={`auth-message auth-message--${message.kind === "error" ? "error" : "info"}`} role={message.kind === "error" ? "alert" : "status"}>
      {message.text}
    </p>
  );
}

export default function TourEditorPage() {
  const { id } = useParams();
  return (
    <AccountLayout title="Tour" intro="Scenes are saved as you type." wide>
      {() => <Editor tourId={id} />}
    </AccountLayout>
  );
}
