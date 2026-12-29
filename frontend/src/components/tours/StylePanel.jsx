import { STYLE_LIST } from "../../../../shared/styles.js";
import { StyleSwatch } from "../styles/StylePicker.jsx";
import { styleNote, styleOfTour, withStyle } from "../../lib/tourStyle.js";

/**
 * The look of the whole video: colours, type, backdrop, frame and motion. Goes through the tour's own edit, so Undo works. The studio,
 * the preview, the shared page and the video export all read it.
 */
export default function StylePanel({ content, edit, disabled }) {
  const current = styleOfTour(content);
  const custom = current?.id === "custom";
  return (
    <section className="transition-panel style-panel" aria-labelledby="style-title" data-testid="style-panel">
      <h3 id="style-title">Style of the video</h3>
      <div role="radiogroup" aria-labelledby="style-title" className="style-panel__list">
        {STYLE_LIST.map((style) => (
          <label key={style.id} className={`style-panel__item${current?.id === style.id ? " is-chosen" : ""}`}>
            <input type="radio" name="tour-style" value={style.id} checked={current?.id === style.id} disabled={disabled} onChange={() => edit((tour) => withStyle(tour, style.id), "style")} data-testid={`tour-style-${style.id}`} />
            <StyleSwatch style={style} />
            <span>
              <strong>{style.name}</strong>
              <span>{style.tagline}</span>
            </span>
          </label>
        ))}
      </div>
      {custom ? <p className="acct-note">This video uses a custom style: {current.name}. Choosing one of the styles above replaces it.</p> : null}
      <p className="acct-note" data-testid="style-note">{styleNote(content)}</p>
    </section>
  );
}
