import { useId } from "react";
import { LAYOUTS, LOOKS, OUTLINE_LIMITS, STORYBOARD_LIMITS, checkOutline } from "../../../../shared/storyboard.js";
import { LAYOUT_HELP, LAYOUT_LABELS, LOOK_LABELS, addScene, moveScene, removeScene, setLook, setTitle, totalSeconds, updateScene } from "../../lib/outline.js";

/**
 * The outline of the video, for the creator to read and change before anything is built. Each scene is one row: its layout, how long,
 * and one sentence saying what it is for. Nothing is built until "Build the scenes" is pressed. Every change is checked by the same
 * rules the helper's outline is, and what is wrong is said in words beside the button, so it can be fixed.
 */
export default function OutlineEditor({ outline, onChange, onConfirm, busy = false, maxSeconds = null, error = "" }) {
  const id = useId();
  const checked = checkOutline(outline, { maxSeconds });
  const problems = checked.ok ? [] : checked.problems;
  const total = totalSeconds(outline);
  const full = outline.scenes.length >= OUTLINE_LIMITS.maxScenes;
  const edit = (change) => onChange(change(outline));
  return (
    <section className="outline" aria-labelledby={`${id}-title`} data-testid="outline-editor">
      <h2 id={`${id}-title`}>The scenes</h2>
      <p className="acct-note">This is the plan for the video, one row for each scene. Change what you like. Nothing is built until you press the button at the end, and each scene is built on its own, so one that goes wrong can be built again.</p>
      <div className="outline__head">
        <div className="auth-field">
          <label htmlFor={`${id}-name`}>Name of the video</label>
          <input id={`${id}-name`} type="text" value={outline.title} maxLength={STORYBOARD_LIMITS.titleLength} onChange={(event) => edit((current) => setTitle(current, event.target.value))} disabled={busy} autoComplete="off" />
        </div>
        <div className="auth-field">
          <label htmlFor={`${id}-look`}>How it moves</label>
          <select id={`${id}-look`} value={outline.look} onChange={(event) => edit((current) => setLook(current, event.target.value))} disabled={busy}>
            {LOOKS.map((name) => (
              <option key={name} value={name}>
                {LOOK_LABELS[name]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ol className="outline__list">
        {outline.scenes.map((scene, index) => {
          const row = `${id}-${index}`;
          return (
            <li key={index} className="outline__scene" data-testid={`outline-scene-${index}`} data-layout={scene.layout}>
              <span className="outline__number" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="outline__fields">
                <div className="outline__line">
                  <label htmlFor={`${row}-layout`} className="visually-hidden">
                    Scene {index + 1} layout
                  </label>
                  <select id={`${row}-layout`} value={scene.layout} onChange={(event) => edit((current) => updateScene(current, index, { layout: event.target.value }))} disabled={busy} title={LAYOUT_HELP[scene.layout]}>
                    {LAYOUTS.map((name) => (
                      <option key={name} value={name}>
                        {LAYOUT_LABELS[name]}
                      </option>
                    ))}
                  </select>
                  <label htmlFor={`${row}-seconds`} className="visually-hidden">
                    Scene {index + 1} length in seconds
                  </label>
                  <input id={`${row}-seconds`} type="number" min={STORYBOARD_LIMITS.minSeconds} max={STORYBOARD_LIMITS.maxSeconds} value={scene.seconds} onChange={(event) => edit((current) => updateScene(current, index, { seconds: event.target.value }))} disabled={busy} className="outline__seconds" />
                  <span className="acct-note">seconds</span>
                </div>
                <label htmlFor={`${row}-purpose`} className="visually-hidden">
                  Scene {index + 1}: what it is for
                </label>
                <textarea id={`${row}-purpose`} rows={2} maxLength={OUTLINE_LIMITS.purpose + 40} value={scene.purpose} onChange={(event) => edit((current) => updateScene(current, index, { purpose: event.target.value }))} disabled={busy} />
                {scene.picture ? <span className="acct-note" data-testid={`outline-picture-${index}`}>Uses the picture {scene.picture.path.split("/").pop()}</span> : null}
              </div>
              <div className="outline__actions" role="group" aria-label={`Scene ${index + 1}`}>
                <button type="button" className="auth-button auth-button--ghost" onClick={() => edit((current) => moveScene(current, index, index - 1))} disabled={busy || index === 0} aria-label={`Move scene ${index + 1} up`}>
                  Up
                </button>
                <button type="button" className="auth-button auth-button--ghost" onClick={() => edit((current) => moveScene(current, index, index + 1))} disabled={busy || index === outline.scenes.length - 1} aria-label={`Move scene ${index + 1} down`}>
                  Down
                </button>
                <button type="button" className="auth-button auth-button--ghost" onClick={() => edit((current) => removeScene(current, index))} disabled={busy || outline.scenes.length <= 1} aria-label={`Remove scene ${index + 1}`}>
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="outline__add">
        <label htmlFor={`${id}-add`} className="visually-hidden">
          Add a scene
        </label>
        <select
          id={`${id}-add`}
          value=""
          onChange={(event) => {
            if (event.target.value) edit((current) => addScene(current, event.target.value));
          }}
          disabled={busy || full}
        >
          <option value="">{full ? `At most ${OUTLINE_LIMITS.maxScenes} scenes` : "Add a scene..."}</option>
          {LAYOUTS.filter((name) => name !== "title" && name !== "end").map((name) => (
            <option key={name} value={name}>
              {LAYOUT_LABELS[name]}: {LAYOUT_HELP[name]}
            </option>
          ))}
        </select>
        <span className="acct-note" data-testid="outline-total">
          {outline.scenes.length} scenes, {total} seconds
        </span>
      </div>
      {problems.length > 0 ? (
        <ul className="auth-message auth-message--error outline__problems" role="alert" data-testid="outline-problems">
          {problems.slice(0, 6).map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="auth-message auth-message--error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="button" className="auth-button auth-button--primary" onClick={onConfirm} disabled={busy || problems.length > 0} data-testid="outline-confirm">
        {busy ? "Starting..." : "Build the scenes"}
      </button>
    </section>
  );
}
