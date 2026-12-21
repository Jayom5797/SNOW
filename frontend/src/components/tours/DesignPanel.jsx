import { useEffect, useRef, useState } from "react";
import { designScene, resultFits, whyNotDesignable, withDesign, withoutDesign } from "../../lib/design.js";
import Orb from "../ui/Orb.jsx";

/**
 * A designed version of the selected scene. A model lays the scene out as code from the words and figures the scene already has, a checker
 * measures the drawing, and the result replaces the stage's simple version in the editor. It never adds a figure or a name: the scene's own
 * text is all it may show. The simple version stays underneath, so switching back loses nothing.
 */
export default function DesignPanel({ tourId, content, scene, onScene, disabled = false }) {
  const [state, setState] = useState({ phase: "idle", progress: 0, message: "" });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const designed = Boolean(scene.composition);
  const busy = state.phase === "working";
  const blocked = whyNotDesignable(content, scene);
  async function design() {
    const sceneKey = scene.key;
    setState({ phase: "working", progress: 0, message: "Starting" });
    const answer = await designScene({ tourId, sceneKey, onProgress: (progress, message) => alive.current && setState({ phase: "working", progress, message }) });
    if (!alive.current) return;
    if (!answer.ok) return setState({ phase: "failed", progress: 0, message: answer.message });
    const fits = resultFits(content, sceneKey, answer.result);
    if (!fits.ok) return setState({ phase: "failed", progress: 0, message: fits.message });
    onScene((current) => (current.key === sceneKey ? withDesign(current, answer.result.composition) : current), `design:${sceneKey}`);
    return setState({ phase: "done", progress: 100, message: "The designed version is on this scene. Open the Scene view to see it." });
  }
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
      {busy ? <progress max="100" value={state.progress} aria-label="Design progress" /> : null}
      {busy && state.message ? <p className="acct-note" role="status">{state.message}. This takes about a minute.</p> : null}
      {blocked && !busy ? <p className="acct-note" data-testid="design-blocked">{blocked}</p> : null}
      {state.phase === "failed" ? <p className="auth-message auth-message--error" role="alert">{state.message}</p> : null}
      {state.phase === "done" ? <p className="acct-note" role="status">{state.message}</p> : null}
      {designed && state.phase !== "done" ? <p className="acct-note" data-testid="design-state">This scene has a designed version. In the exported video and the shared page it still shows the simple version for now.</p> : null}
    </section>
  );
}
