import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import useDiagrams, { describeDiagram } from "../hooks/useDiagrams.js";
import useDraft from "../hooks/useDraft.js";
import { backend } from "../lib/backend.js";
import { createDiagram, duplicateDiagram } from "../lib/diagramLibrary.js";

function SaveLine({ save, problems }) {
  if (save === "conflict") return <p className="save-status save-status--bad" role="alert">This tour was changed in another tab, so these edits can't be saved. Go back to the tour and reload it.</p>;
  if (save === "failed") return <p className="save-status save-status--bad" role="alert">Your last change couldn't be saved. It is still on this page, and it will be tried again with your next change.</p>;
  if (save === "invalid") {
    return (
      <p className="save-status save-status--bad" role="alert">
        Not saved: {problems[0]?.message}
      </p>
    );
  }
  return (
    <p className="save-status" role="status">
      {save === "saving" ? "Saving..." : save === "dirty" ? "Unsaved changes" : "All changes saved"}
    </p>
  );
}

// How many scenes (in all of the user's drafts) use a diagram.
function useUsage(diagramId, refreshKey) {
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    setUsage(null);
    if (!diagramId) return undefined;
    let stale = false;
    backend.rpc("diagram_usage", { p_diagram_id: diagramId }).then(({ data, error }) => {
      if (!stale) setUsage(error ? null : data);
    });
    return () => {
      stale = true;
    };
  }, [diagramId, refreshKey]);
  return usage;
}

function DiagramSection({ draft, scene, repositoryId, onAssign }) {
  const library = useDiagrams(repositoryId);
  const [pick, setPick] = useState("");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [assigned, setAssigned] = useState(0);
  const current = library.diagrams.find((item) => item.id === scene.diagram_id) ?? null;
  const usage = useUsage(scene.diagram_id, `${assigned}-${draft.save}`);
  const pinned = draft.draft?.snapshot_id;
  const others = library.diagrams.filter((item) => item.id !== scene.diagram_id);

  function assign(id) {
    onAssign(id);
    setAssigned((value) => value + 1);
    setPick("");
  }

  async function makeCopy() {
    setBusy(true);
    setProblem("");
    const result = await duplicateDiagram(current, `${current.name} (${scene.title})`);
    setBusy(false);
    if (!result.ok) setProblem(result.message);
    else {
      assign(result.id);
      library.reload();
    }
  }

  async function makeNew(event) {
    event.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setProblem("");
    const result = await createDiagram(repositoryId, newName);
    setBusy(false);
    if (!result.ok) setProblem(result.message);
    else {
      assign(result.id);
      setNewName("");
      library.reload();
    }
  }

  if (library.status === "loading") return <p role="status">Loading your diagrams...</p>;
  if (library.status === "error") {
    return (
      <div role="alert">
        <p>Your diagrams didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={library.reload}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="scene-diagram">
      {scene.diagram_id && !current ? (
        <p className="auth-message auth-message--error" role="alert">
          This scene points at a diagram that no longer exists. Choose another one below.
        </p>
      ) : null}
      {current ? (
        <div className="scene-diagram__current" data-testid="current-diagram">
          <h3>{current.name}</h3>
          <p>
            {describeDiagram(current.content)}.{" "}
            {usage === null ? "" : usage === 1 ? "Used only in this scene." : `Used in ${usage} scenes, so changes to it apply to all of them.`}
          </p>
          {current.snapshot_id !== pinned ? (
            <p className="acct-note" role="status">
              This diagram was drawn on a different import than this tour uses, so its code references may not match this tour's code.
            </p>
          ) : null}
          <div className="scene-row__actions">
            <Link to={`/diagrams/${current.id}`} className="auth-button auth-button--ghost">
              Edit diagram
            </Link>
            <button type="button" className="auth-button auth-button--ghost" onClick={makeCopy} disabled={busy}>
              Make a copy for this scene
            </button>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => assign(null)} disabled={busy}>
              Remove from this scene
            </button>
          </div>
        </div>
      ) : (
        !scene.diagram_id && <p className="acct-note">This scene has no diagram yet. Choose one from your library, or draw a new one.</p>
      )}

      {others.length > 0 ? (
        <form
          className="scene-diagram__pick"
          onSubmit={(event) => {
            event.preventDefault();
            if (pick) assign(pick);
          }}
        >
          <div className="auth-field">
            <label htmlFor="pick-diagram">{current ? "Use a different diagram" : "Use a diagram from your library"}</label>
            <select id="pick-diagram" value={pick} onChange={(event) => setPick(event.target.value)}>
              <option value="">Choose a diagram</option>
              {others.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({describeDiagram(item.content)})
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="auth-button auth-button--ghost" disabled={!pick}>
            Use this diagram
          </button>
        </form>
      ) : null}

      <form className="scene-diagram__new" onSubmit={makeNew}>
        <div className="auth-field">
          <label htmlFor="new-diagram-name">Draw a new diagram for this scene</label>
          <input id="new-diagram-name" type="text" value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={120} placeholder={scene.title} autoComplete="off" disabled={busy} />
        </div>
        <button type="submit" className="auth-button auth-button--ghost" disabled={busy || !newName.trim()}>
          Create diagram
        </button>
      </form>
      <FormMessage kind="error">{problem}</FormMessage>
    </div>
  );
}

function SceneEditor({ tourId, sceneKey }) {
  const draft = useDraft(tourId);
  const scene = draft.content?.scenes.find((candidate) => candidate.key === sceneKey) ?? null;

  if (draft.status === "loading") return <p className="acct-notice" role="status">Loading the scene...</p>;
  if (draft.status === "missing" || draft.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>{draft.status === "missing" ? "That tour wasn't found." : "The tour didn't load. Check your connection and try again."}</p>
        {draft.status === "error" ? (
          <button type="button" className="auth-button auth-button--ghost" onClick={draft.reload}>
            Try again
          </button>
        ) : null}
        <Link to="/tours">Back to your tours</Link>
      </div>
    );
  }
  if (!scene) {
    return (
      <div className="acct-notice" role="alert">
        <p>That scene isn't in this tour. It may have been deleted.</p>
        <Link to={`/tours/${tourId}`}>Back to the tour</Link>
      </div>
    );
  }

  const assign = (diagramId) =>
    draft.edit((current) => ({ ...current, scenes: current.scenes.map((candidate) => (candidate.key === sceneKey ? { ...candidate, diagram_id: diagramId } : candidate)) }));

  return (
    <div className="scene-editor">
      <header className="scene-editor__head">
        <Link to={`/tours/${tourId}`}>Back to the tour</Link>
        <h2>{scene.title}</h2>
        <SaveLine save={draft.save} problems={draft.problems} />
      </header>
      <section className="acct-panel" aria-labelledby="scene-diagram-title">
        <header className="acct-panel__head">
          <h2 id="scene-diagram-title">Diagram</h2>
        </header>
        <DiagramSection draft={draft} scene={scene} repositoryId={draft.tour.repository_id} onAssign={assign} />
      </section>
    </div>
  );
}

export default function SceneEditorPage() {
  const { id, key } = useParams();
  return (
    <AccountLayout title="Scene" intro="Choose the diagram this scene explains.">
      {() => <SceneEditor tourId={id} sceneKey={key} />}
    </AccountLayout>
  );
}
