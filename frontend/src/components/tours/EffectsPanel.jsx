import { FX_ACCENTS, FX_BACKDROPS, FX_BLUR, FX_FLAGS } from "../../../../shared/tour-schema.js";
import { FX_LABELS, fxOf, withFx } from "../../lib/transitions.js";

/**
 * Motion and finishing effects for the whole video: a moving backdrop, darker corners, film grain, glow on what is being discussed,
 * a light sweep between scenes, a slow push-in, and motion blur. They go through the tour's own edit, so Undo works. They are drawn by
 * the video (Play all, "Video (as exported)", and the MP4 export). The classic player and the shared page do not draw them.
 */
export default function EffectsPanel({ content, edit, disabled }) {
  const fx = fxOf(content);
  const set = (name, value) => edit((tour) => withFx(tour, name, value), `fx-${name}`);
  const slow = Boolean(fx.backdrop || fx.grain || fx.motion_blur);
  return (
    <section className="transition-panel" aria-labelledby="fx-title" data-testid="effects-panel">
      <h3 id="fx-title">Motion and finish</h3>
      <label htmlFor="fx-backdrop">Background</label>
      <select id="fx-backdrop" value={fx.backdrop ?? ""} disabled={disabled} onChange={(event) => set("backdrop", event.target.value)}>
        <option value="">{FX_LABELS.backdrop[""]}</option>
        {FX_BACKDROPS.map((name) => (
          <option key={name} value={name}>
            {FX_LABELS.backdrop[name]}
          </option>
        ))}
      </select>
      <label htmlFor="fx-accent">Colours</label>
      <select id="fx-accent" value={fx.accent ?? ""} disabled={disabled} onChange={(event) => set("accent", event.target.value)}>
        <option value="">{FX_LABELS.accent[""]}</option>
        {FX_ACCENTS.map((name) => (
          <option key={name} value={name}>
            {FX_LABELS.accent[name]}
          </option>
        ))}
      </select>
      <fieldset className="fx-flags">
        <legend>Finishing</legend>
        {FX_FLAGS.map((name) => (
          <label key={name} className="fx-flag">
            <input type="checkbox" checked={fx[name] === true} disabled={disabled} onChange={(event) => set(name, event.target.checked)} />
            {FX_LABELS.flags[name]}
          </label>
        ))}
      </fieldset>
      <label htmlFor="fx-blur">Motion blur</label>
      <select id="fx-blur" value={fx.motion_blur ?? ""} disabled={disabled} onChange={(event) => set("motion_blur", event.target.value)}>
        <option value="">{FX_LABELS.motion_blur[""]}</option>
        {FX_BLUR.map((name) => (
          <option key={name} value={name}>
            {FX_LABELS.motion_blur[name]}
          </option>
        ))}
      </select>
      <p className="acct-note">
        These show in Play all (Video view) and in the exported MP4, not in the shared page.
        {slow ? " A moving background, film grain or motion blur makes the export slower, so the longest video you can export gets shorter." : ""}
      </p>
    </section>
  );
}
