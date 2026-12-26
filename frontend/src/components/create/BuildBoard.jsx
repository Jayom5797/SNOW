import { Link } from "react-router-dom";
import { LAYOUT_LABELS, SCENE_STATES } from "../../lib/outline.js";
import Orb from "../ui/Orb.jsx";

const stateText = (state) => (state.status === "building" && state.placing ? "Putting it in the video" : SCENE_STATES[state.status]);

/**
 * The scenes while they are being built. Each is one row with its state; a scene that is ready is already in the tour, so the editor
 * can be opened at any time and the scenes still being built fill in as they finish. A scene that could not be built says why and can
 * be built again on its own.
 */
export default function BuildBoard({ outline, states, summary, tourId, onRetry, editorHref, designer = null, voices = null }) {
  const heading = summary.finished
    ? summary.failed === 0
      ? "Every scene is built."
      : `${summary.ready} of ${summary.total} scenes are built. ${summary.failed === 1 ? "One could not be" : `${summary.failed} could not be`} built.`
    : `Building the scenes: ${summary.ready} of ${summary.total} are ready.`;
  return (
    <section className="build" aria-labelledby="build-title" data-testid="build-board">
      <h2 id="build-title">Building the scenes</h2>
      <p role="status" aria-live="polite" data-testid="build-status">
        {heading}
      </p>
      {designer && summary.finished && (designer.eligible.length > 0 || designer.running) ? (
        <div className="build__design" data-testid="design-panel">
          <h3>Design the figure scenes</h3>
          <p className="acct-note">
            {designer.eligible.length === 1 ? "One scene has" : `${designer.eligible.length} scenes have`} figures or stages. A model can lay each one out as its own designed scene, using only the words and
            figures already in it. It takes about a minute for each scene and the scenes are done one after another. The plain version stays underneath, and you can switch back in the editor.
          </p>
          <button type="button" className="auth-button auth-button--primary" onClick={designer.start} disabled={designer.running || designer.eligible.length === 0} data-testid="design-start">
            {designer.running ? "Designing" : designer.eligible.length === 1 ? "Design this scene" : `Design these ${designer.eligible.length} scenes`}
          </button>
        </div>
      ) : null}
      {voices && summary.finished && (voices.needing.length > 0 || voices.running) ? (
        <div className="build__design" data-testid="voice-panel">
          <h3>Add a voice</h3>
          <p className="acct-note">
            {voices.needing.length === 1 ? "One scene has" : `${voices.needing.length} scenes have`} a script and no voice yet. A made voice reads each script. It is labelled as AI in the video, and you can record your own over it
            in the editor at any time. Each voice takes a few seconds, two at a time.
          </p>
          <label htmlFor="voice-pick" className="build__voice-label">
            Voice
          </label>
          <select id="voice-pick" value={voices.voice} onChange={(event) => voices.setVoice(event.target.value)} disabled={voices.running} data-testid="voice-pick">
            {voices.voices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label ?? item.id}
              </option>
            ))}
          </select>
          <button type="button" className="auth-button auth-button--primary" onClick={voices.start} disabled={voices.running || voices.needing.length === 0} data-testid="voice-start">
            {voices.running ? "Making the voices" : voices.needing.length === 1 ? "Make this voice" : `Make ${voices.needing.length} voices`}
          </button>
        </div>
      ) : null}
      <ol className="build__list">
        {outline.scenes.map((scene, index) => {
          const state = states[index];
          return (
            <li key={index} className="build__scene" data-testid={`build-scene-${index}`} data-status={state.status}>
              <span className="outline__number" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="build__body">
                <strong>
                  {LAYOUT_LABELS[scene.layout]}
                  <span className="acct-note"> · {scene.seconds} s</span>
                </strong>
                <span className="build__purpose">{scene.purpose}</span>
                {state.status === "failed" ? (
                  <span className="auth-message auth-message--error" role="alert">
                    {state.message}
                  </span>
                ) : null}
                {state.note ? <span className="acct-note">{state.note}</span> : null}
                {designer && designer.stateOf(index).status === "failed" ? (
                  <span className="auth-message auth-message--error" role="alert" data-testid={`design-failed-${index}`}>
                    The designed version failed: {designer.stateOf(index).message}
                  </span>
                ) : null}
              </div>
              <div className="build__state">
                {state.status === "building" ? <Orb state="working" size={20} label={`Scene ${index + 1} is being built`} /> : null}
                <span data-testid={`build-state-${index}`}>{stateText(state)}</span>
                {state.status === "failed" ? (
                  <button type="button" className="auth-button auth-button--ghost" onClick={() => onRetry(index)} data-testid={`build-retry-${index}`}>
                    Build again
                  </button>
                ) : null}
                {voices && voices.stateOf(index).status === "failed" ? (
                  <span className="auth-message auth-message--error" role="alert" data-testid={`voice-failed-${index}`}>
                    The voice failed: {voices.stateOf(index).message}
                  </span>
                ) : null}
                {designer && designer.stateOf(index).status === "designing" ? (
                  <>
                    <Orb state="working" size={20} label={`Scene ${index + 1} is being designed`} />
                    <span data-testid={`design-state-${index}`}>Designing{designer.stateOf(index).message ? `: ${designer.stateOf(index).message}` : ""}</span>
                  </>
                ) : null}
                {designer && designer.stateOf(index).status === "done" ? <span className="acct-note" data-testid={`design-state-${index}`}>Designed</span> : null}
                {voices && voices.stateOf(index).status === "working" ? (
                  <>
                    <Orb state="working" size={20} label={`The voice of scene ${index + 1} is being made`} />
                    <span data-testid={`voice-state-${index}`}>Making the voice</span>
                  </>
                ) : null}
                {voices && voices.stateOf(index).status === "done" ? <span className="acct-note" data-testid={`voice-state-${index}`}>Voice added</span> : null}
                {voices && voices.stateOf(index).status === "failed" && !voices.running ? (
                  <button type="button" className="auth-button auth-button--ghost" onClick={() => voices.retry(index)} data-testid={`voice-retry-${index}`}>
                    Make the voice again
                  </button>
                ) : null}
                {designer && designer.stateOf(index).status === "failed" && !designer.running ? (
                  <button type="button" className="auth-button auth-button--ghost" onClick={() => designer.retry(index)} data-testid={`design-retry-${index}`}>
                    Design again
                  </button>
                ) : null}
                {state.status === "ready" ? (
                  <Link to={`${editorHref}${editorHref.includes("?") ? "&" : "?"}scene=scene-${index + 1}`} className="auth-button auth-button--ghost" data-testid={`build-open-${index}`}>
                    Open
                  </Link>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="build__footer">
        <Link to={editorHref} className="auth-button auth-button--primary" data-testid="build-editor">
          {summary.finished ? "Open the editor" : "Open the editor now"}
        </Link>
        {!summary.finished ? <span className="acct-note">The scenes still being built appear in the editor as they finish. Keep this page open until they are all in: it is what puts each scene into your video.</span> : null}
        <Link to="/tours" className="acct-note">
          All your tours
        </Link>
      </div>
    </section>
  );
}
