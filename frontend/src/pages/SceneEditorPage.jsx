import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import useDiagrams, { describeDiagram } from "../hooks/useDiagrams.js";
import useDraft from "../hooks/useDraft.js";
import PageTrail from "../components/nav/PageTrail.jsx";
import { backend } from "../lib/backend.js";
import { diagramAddress, stripReturn } from "../lib/nav.js";
import RecordPanel from "../components/tours/RecordPanel.jsx";
import UndoRedo from "../components/tours/UndoRedo.jsx";
import HighlightEditor from "../components/tours/HighlightEditor.jsx";
import TranscriptPanel from "../components/tours/TranscriptPanel.jsx";
import CutsPanel from "../components/tours/CutsPanel.jsx";
import useTranscriptWords from "../hooks/useTranscriptWords.js";
import { playWindow, splitAtCuts } from "../lib/timeline.js";
import { activeHighlight } from "../lib/playback.js";
import { presenterFor } from "../../../shared/tour-schema.js";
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

function DiagramSection({ draft, scene, repositoryId, library, onAssign }) {
  const here = useLocation();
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
            <Link to={diagramAddress(current.id, stripReturn(`${here.pathname}${here.search}`))} className="auth-button auth-button--ghost" data-testid="edit-diagram-link">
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

// Confirming fixes the diagram the narration will be recorded against. The scene remembers the
// diagram's revision at that moment, so a later change to the diagram is noticed.
function ConfirmSection({ scene, diagram, onConfirm, onUnlock }) {
  if (!scene.diagram_id) return <p className="acct-note">Choose a diagram above first.</p>;
  if (!diagram) return <p className="acct-note">The diagram isn't available yet.</p>;
  const nodes = diagram.content?.nodes?.length ?? 0;
  if (nodes === 0) {
    return (
      <p className="acct-note">
        This diagram has no nodes yet. <Link to={`/diagrams/${diagram.id}`}>Add some</Link>, then come back to confirm it.
      </p>
    );
  }
  if (scene.confirmed_revision === diagram.revision) {
    return (
      <div data-testid="confirmed">
        <p role="status">Diagram confirmed. You can record this scene now.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={onUnlock}>
          Unlock to change the diagram
        </button>
      </div>
    );
  }
  return (
    <div>
      {scene.confirmed_revision ? (
        <p className="auth-message auth-message--error" role="alert">
          The diagram changed after you confirmed it. Check it, then confirm it again. A recording made before the change may point at things that moved.
        </p>
      ) : (
        <p className="acct-note">Confirm the diagram when it shows what you want to explain. Recording opens after that.</p>
      )}
      <button type="button" className="auth-button auth-button--primary" onClick={onConfirm}>
        {scene.confirmed_revision ? "Confirm the diagram again" : "Confirm the diagram"}
      </button>
    </div>
  );
}

// Everything a scene needs: its diagram, confirming it, recording, highlights, cuts and the
// transcript. It does not load the tour itself: the studio passes its own draft and diagram
// library, so there is one saved copy of the tour on the page.
export function SceneWorkflow({ tourId, sceneKey, draft, library }) {
  const scene = draft.content?.scenes.find((candidate) => candidate.key === sceneKey) ?? null;
  // The recording saved on this visit gets its transcript written automatically.
  const [justSaved, setJustSaved] = useState(null);
  const [position, setPosition] = useState(0);
  // The words are read again when a transcript finishes (the key changes with the draft's recording).
  const words = useTranscriptWords(scene?.recording?.id ?? null, justSaved);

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

  const changeScene = (apply) => draft.edit((current) => ({ ...current, scenes: current.scenes.map((candidate) => (candidate.key === sceneKey ? apply(candidate) : candidate)) }));
  // A different diagram is a different thing to confirm.
  const assign = (diagramId) => changeScene((candidate) => ({ ...candidate, diagram_id: diagramId, confirmed_revision: null }));
  const diagram = library.diagrams.find((item) => item.id === scene.diagram_id) ?? null;
  const confirmed = Boolean(diagram) && scene.confirmed_revision === diagram.revision;
  const layout = presenterFor(draft.content, scene);
  // Skipped parts become real cuts: each part that is kept is its own scene. Returns a message for the panel.
  const splitAt = (cuts) => {
    const scenes = draft.content.scenes.map((candidate) => (candidate.key === sceneKey ? { ...candidate, cuts } : candidate));
    const result = splitAtCuts(scenes, sceneKey);
    if (!result.ok) return result.message;
    draft.edit((current) => ({ ...current, scenes: result.scenes }));
    return `Done. This scene is now ${result.keys.length} ${result.keys.length === 1 ? "scene" : "scenes"}, one for each part that is kept.`;
  };
  const sceneIndex = draft.content.scenes.findIndex((candidate) => candidate.key === sceneKey);
  const previousScene = draft.content.scenes[sceneIndex - 1] ?? null;
  const nextScene = draft.content.scenes[sceneIndex + 1] ?? null;

  return (
    <div className="scene-editor">
      <header className="scene-editor__head">
        <PageTrail items={[{ label: "Tours", to: "/tours" }, { label: draft.tour.title, to: `/tours/${tourId}?scene=${encodeURIComponent(sceneKey)}` }, { label: scene.title || "Scene" }]} fallback={{ to: `/tours/${tourId}`, label: "Back to the tour" }} />
        <h2>{scene.title}</h2>
      </header>
      <section className="acct-panel" aria-labelledby="scene-diagram-title">
        <header className="acct-panel__head">
          <h2 id="scene-diagram-title">Diagram</h2>
        </header>
        <DiagramSection draft={draft} scene={scene} repositoryId={draft.tour.repository_id} library={library} onAssign={assign} />
      </section>
      <section className="acct-panel" aria-labelledby="scene-confirm-title">
        <header className="acct-panel__head">
          <h2 id="scene-confirm-title">Confirm the diagram</h2>
        </header>
        <ConfirmSection scene={scene} diagram={diagram} onConfirm={() => changeScene((candidate) => ({ ...candidate, confirmed_revision: diagram.revision }))} onUnlock={() => changeScene((candidate) => ({ ...candidate, confirmed_revision: null }))} />
      </section>
      <section className="acct-panel" aria-labelledby="scene-record-title">
        <header className="acct-panel__head">
          <h2 id="scene-record-title">Record</h2>
        </header>
        {confirmed ? (
          <RecordPanel
            tourId={tourId}
            scene={scene}
            diagram={diagram}
            layout={layout}
            onLayout={(next) => changeScene((candidate) => ({ ...candidate, presenter: next }))}
            onApplyLayoutToTour={() =>
              draft.edit((current) => ({ ...current, presenter: layout, scenes: current.scenes.map(({ presenter: _own, ...rest }) => rest) }))
            }
            onSaved={(recording) => {
              setJustSaved(recording.id);
              changeScene(({ trim: _old, cuts: _cuts, voice: _voice, ...candidate }) => ({ ...candidate, recording }));
            }}
            sharedWith={draft.content.scenes.filter((other) => other.key !== scene.key && scene.recording && other.recording?.id === scene.recording.id).length}
            highlight={activeHighlight(scene.highlights, position)}
            onTime={setPosition}
            onRemoved={() => changeScene(({ trim: _old, cuts: _cuts, voice: _voice, ...candidate }) => ({ ...candidate, recording: null, highlights: [] }))}
          />
        ) : (
          <p className="acct-note">Recording opens after you confirm the diagram.</p>
        )}
      </section>
      {confirmed && scene.recording ? (
        <section className="acct-panel" aria-labelledby="scene-highlights-title">
          <header className="acct-panel__head">
            <h2 id="scene-highlights-title">Highlights</h2>
          </header>
          <HighlightEditor diagram={diagram?.content} highlights={scene.highlights ?? []} positionMs={position} durationMs={scene.recording.duration_ms ?? 0} onChange={(highlights) => changeScene((candidate) => ({ ...candidate, highlights }))} words={words.words} window={{ startMs: playWindow(scene).start, endMs: playWindow(scene).end }} />
        </section>
      ) : null}
      {confirmed && scene.recording ? (
        <section className="acct-panel" aria-labelledby="scene-cuts-title">
          <header className="acct-panel__head">
            <h2 id="scene-cuts-title">Tighten the narration</h2>
          </header>
          <CutsPanel
            scene={scene}
            words={words.words}
            wordsStatus={words.status}
            onApply={(cuts) => changeScene((candidate) => ({ ...candidate, cuts }))}
            onClear={() => changeScene(({ cuts: _cuts, ...candidate }) => candidate)}
            onSplit={splitAt}
          />
        </section>
      ) : null}
      <section className="acct-panel" aria-labelledby="scene-transcript-title">
        <header className="acct-panel__head">
          <h2 id="scene-transcript-title">Transcript</h2>
        </header>
        <TranscriptPanel recordingId={scene.recording?.id ?? null} autoStart={justSaved !== null && justSaved === scene.recording?.id} />
      </section>
      <nav className="scene-editor__foot" aria-label="Move between scenes" data-testid="scene-foot">
        {previousScene ? (
          <Link to={`/tours/${tourId}/scenes/${previousScene.key}`} className="auth-button auth-button--ghost">
            Previous scene
          </Link>
        ) : null}
        <Link to={`/tours/${tourId}`} className="auth-button auth-button--ghost">
          Back to the editor
        </Link>
        {nextScene ? (
          <Link to={`/tours/${tourId}/scenes/${nextScene.key}`} className="auth-button">
            Next scene: {nextScene.title}
          </Link>
        ) : (
          <span className="acct-note">This is the last scene.</span>
        )}
      </nav>
    </div>
  );
}
