import { CAPTION_STYLES, TRANSITION_LIMITS, TRANSITION_TYPES } from "../../../../shared/tour-schema.js";
import { CAPTION_LABELS, TRANSITION_LABELS, transitionOf, withCaptionStyle, withTransition } from "../../lib/transitions.js";

/**
 * How one scene gives way to the next, for the whole tour. Goes through the tour's own edit, so Undo works. The preview, the shared
 * page and the video export all use it. A cut stores nothing.
 */
export default function TransitionPanel({ content, edit, disabled }) {
  const current = transitionOf(content);
  const set = (type, ms) => edit((tour) => withTransition(tour, type, ms), "transition");
  return (
    <section className="transition-panel" aria-labelledby="transition-title" data-testid="transition-panel">
      <h3 id="transition-title">Between scenes</h3>
      <label htmlFor="transition-type">How the next scene arrives</label>
      <select id="transition-type" value={current.type} disabled={disabled} onChange={(event) => set(event.target.value, current.ms)}>
        {TRANSITION_TYPES.map((type) => (
          <option key={type} value={type}>
            {TRANSITION_LABELS[type]}
          </option>
        ))}
      </select>
      {current.type !== "cut" ? (
        <>
          <label htmlFor="transition-ms">Length: {(current.ms / 1000).toFixed(1)} seconds</label>
          <input
            id="transition-ms"
            type="range"
            min={TRANSITION_LIMITS.minMs}
            max={TRANSITION_LIMITS.maxMs}
            step={100}
            value={current.ms}
            disabled={disabled}
            onChange={(event) => set(current.type, Number(event.target.value))}
          />
        </>
      ) : null}
      <p className="acct-note">The preview and the shared page show the next scene coming in. A video export blends the two scenes.</p>
      <label htmlFor="caption-style">How the words of the captions are drawn</label>
      <select id="caption-style" value={content.caption_style ?? "plain"} disabled={disabled} onChange={(event) => edit((tour) => withCaptionStyle(tour, event.target.value), "caption-style")}>
        {CAPTION_STYLES.map((style) => (
          <option key={style} value={style}>
            {CAPTION_LABELS[style]}
          </option>
        ))}
      </select>
    </section>
  );
}
