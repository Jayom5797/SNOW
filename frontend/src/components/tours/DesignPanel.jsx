import { useEffect, useRef, useState } from "react";
import { MAX_CHANGE_CHARS, designScene, resultFits, whyNotChangeable, whyNotDesignable, withDesign, withoutDesign } from "../../lib/design.js";
import Orb from "../ui/Orb.jsx";

/**
 * A designed version of the selected scene. A model lays the scene out as code from the words and figures the scene already has, a checker
 * measures the drawing, and the result replaces the stage's simple version in the editor. It never adds a figure or a name: the scene's own
 * text is all it may show. The simple version stays underneath, so switching back loses nothing.
 */
export default function DesignPanel({ tourId, content, scene, onScene, disabled = false }) {
  const [state, setState] = useState({ phase: "idle", progress: 0, message: "" });
  const [wish, setWish] = useState("");
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const designed = Boolean(scene.composition);
  const busy = state.phase === "working";
  const blocked = whyNotDesignable(content, scene);
  // One run, for a first design and for a change alike. A change is a separate step in the undo history, so it can be taken back on its own.
  async function run(change) {
    const sceneKey = scene.key;
    setState({ phase: "working", progress: 0, message: "Starting" });
    const answer = await designScene({ tourId, sceneKey, ...(change !== undefined ? { change } : {}), onProgress: (progress, message) => alive.current && setState({ phase: "working", progress, message }) });
    if (!alive.current) return;
    if (!answer.ok) return setState({ phase: "failed", progress: 0, message: answer.message });
    const fits = resultFits(content, sceneKey, answer.result);
    if (!fits.ok) return setState({ phase: "failed", progress: 0, message: fits.message });
    onScene((current) => (current.key === sceneKey ? withDesign(current, answer.result.composition) : current), change !== undefined ? `design-change:${sceneKey}:${Date.now()}` : `design:${sceneKey}`);
    if (change !== undefined) setWish("");
    return setState({ phase: "done", progress: 100, message: change !== undefined ? "The change is on this scene. Undo takes it back." : "The designed version is on this scene. Open the Scene view to see it." });
  }
  const design = () => run(undefined);
  const askedFor = wish.trim();
  const unsendable = whyNotChangeable(scene, wish);
  function simple() {
    const sceneKey = scene.key;
    onScene((current) => (current.key === sceneKey ? withoutDesign(current) : current), `design:${sceneKey}`);
    setState({ phase: "idle", progress: 0, message: "" });
  }
  return (
    <section className="design-panel" aria-label="Designed version" data-testid="design-panel">
      <strong>Designed version</strong>
      <p className="acct-note">A model lays this scene out again from its own words and figures. It adds nothing new, and the simple version stays underneath.</p>
      <button type="button" className="auth-button auth-button--primary" onClick={design} disabled={disabled || busy || Boolean(blocked)} aria-busy={busy} data-testid="design-button">
        {busy ? (
          <>
            <Orb state="composing" size={20} label="Designing the scene" decorative /> Designing the scene...
          </>
        ) : designed ? "Design it again" : "Design this scene"}
      </button>
      {designed ? (
        <button type="button" className="auth-button auth-button--ghost" onClick={simple} disabled={disabled || busy} data-testid="design-undo">
          Use the simple version
        </button>
      ) : null}
      {designed ? (
        <form className="design-panel__change" onSubmit={(event) => { event.preventDefault(); if (!unsendable && !busy && !disabled) run(askedFor); }} data-testid="design-change">
          <label htmlFor={`design-wish-${scene.key}`}>Ask for a change</label>
          <textarea id={`design-wish-${scene.key}`} rows={2} maxLength={MAX_CHANGE_CHARS + 50} value={wish} disabled={disabled || busy} onChange={(event) => setWish(event.target.value)} placeholder="For example: put the picture on the right and make the bars thicker." />
          <p className="acct-note" data-count={wish.length > MAX_CHANGE_CHARS ? "over" : "ok"}>{wish.length} of {MAX_CHANGE_CHARS} characters. It can rearrange and restyle, but cannot add a figure or a name the scene does not already have.</p>
          <button type="submit" className="auth-button auth-button--primary" disabled={disabled || busy || Boolean(unsendable)} data-testid="design-change-button">
            Make this change
          </button>
        </form>
      ) : null}
      {busy ? <progress max="100" value={state.progress} aria-label="Design progress" /> : null}
      {busy && state.message ? <p className="acct-note" role="status">{state.message}. This takes about a minute.</p> : null}
      {blocked && !busy ? <p className="acct-note" data-testid="design-blocked">{blocked}</p> : null}
      {state.phase === "failed" ? <p className="auth-message auth-message--error" role="alert">{state.message}</p> : null}
      {state.phase === "done" ? <p className="acct-note" role="status">{state.message}</p> : null}
      {designed && state.phase !== "done" ? <p className="acct-note" data-testid="design-state">This scene has a designed version. In the exported video and the shared page it still shows the simple version for now.</p> : null}
    </section>
  );
}
