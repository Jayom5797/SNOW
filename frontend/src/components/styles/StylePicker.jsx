import { useId } from "react";
import { STYLE_DIRECTION, STYLE_LIST } from "../../../../shared/styles.js";
import "../../styles/style-picker.css";

/** A small drawing of a style: its page, its panel, its accent and the first letters in its own headline typeface. */
export function StyleSwatch({ style }) {
  const t = style.tokens;
  return (
    <span className="style-swatch" aria-hidden="true" style={{ background: t.backdrop.a, borderColor: t.palette.line, color: t.palette.text }}>
      <span className="style-swatch__word" style={{ fontFamily: `"${t.fonts.display}", sans-serif`, fontWeight: t.type.weight, textTransform: t.type.upper ? "uppercase" : "none" }}>
        Aa
      </span>
      <span className="style-swatch__panel" style={{ background: t.palette.panel, borderColor: t.palette.line, borderRadius: Math.min(t.shape.radius, 10) }} />
      <span className="style-swatch__dot" style={{ background: t.palette.flame }} />
    </span>
  );
}

/**
 * The look of a video, chosen before it is made. Auto lets the helper choose from the brief and say why; Custom takes the creator's own
 * words. `value` is { id, direction? } as sent to the server (see checkStyleRequest in shared/styles.js).
 */
export default function StylePicker({ value, onChange, disabled = false }) {
  const name = useId();
  const directionId = useId();
  const set = (id) => onChange(id === "custom" ? { id, direction: value.direction ?? "" } : { id });
  const options = [
    { id: "auto", title: "Auto", line: "The helper picks the style that fits your video and tells you why.", swatch: null },
    ...STYLE_LIST.map((style) => ({ id: style.id, title: style.name, line: style.tagline, swatch: style })),
    { id: "custom", title: "Custom", line: "Describe the look in your own words.", swatch: null },
  ];
  const direction = value.direction ?? "";
  return (
    <fieldset className="style-picker" disabled={disabled} data-testid="style-picker">
      <legend>How should it look?</legend>
      <div className="style-picker__grid">
        {options.map((option) => (
          <label key={option.id} className={`style-option${value.id === option.id ? " is-chosen" : ""}`}>
            <input type="radio" name={name} value={option.id} checked={value.id === option.id} onChange={() => set(option.id)} data-testid={`style-${option.id}`} />
            {option.swatch ? <StyleSwatch style={option.swatch} /> : <span className="style-swatch style-swatch--plain" aria-hidden="true">{option.id === "auto" ? "Auto" : "Aa"}</span>}
            <span className="style-option__text">
              <strong>{option.title}</strong>
              <span>{option.line}</span>
            </span>
          </label>
        ))}
      </div>
      {value.id === "custom" ? (
        <div className="auth-field">
          <label htmlFor={directionId}>Describe the look</label>
          <textarea id={directionId} rows={3} maxLength={STYLE_DIRECTION.max} value={direction} onChange={(event) => onChange({ id: "custom", direction: event.target.value })} placeholder="For example: warm paper background, big serif headlines, one green accent, calm movement." data-testid="style-direction" />
          <span className="acct-note">
            {direction.trim().length < STYLE_DIRECTION.min ? `At least ${STYLE_DIRECTION.min} characters. ` : ""}
            {direction.length} of {STYLE_DIRECTION.max}. The colours are checked so the text stays readable.
          </span>
        </div>
      ) : null}
    </fieldset>
  );
}

/** What the picker's value means for the start button: true when it can be sent. */
export const styleReady = (value) => value.id !== "custom" || (value.direction ?? "").trim().length >= STYLE_DIRECTION.min;
