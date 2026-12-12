import { CORNERS, SHAPES, faceWidth, isFree, nearestSize, placeFace, placeInCorner, presetFace, resizeFace } from "../../lib/face.js";
import { LIGHTS, lightOf, withLight } from "../../lib/light.js";
import { LOOK_PRESETS, normalizeLook, presetOf, withLook } from "../../lib/look.js";

/**
 * The camera's frame and look in one small panel: size, shape, where it sits, mirror, and brightness, contrast and colour.
 * It works on the layout the monitor and the recorder both draw, so a change shows at once. `onChange(layout)` gets the whole new layout.
 * The frame can also be dragged and resized right on the picture; this panel is the same thing with numbers and the keyboard.
 */
export default function CameraControls({ layout, onChange, disabled = false, opens = "up" }) {
  const free = isFree(layout);
  const width = faceWidth(layout);
  const look = normalizeLook(layout.look);
  const setSize = (percent) => {
    const w = Math.round(percent * 100);
    onChange(free ? resizeFace(layout, w) : placeInCorner(layout, w));
  };
  const setShape = (shape) => onChange(free ? placeFace({ ...layout, shape }, { w: layout.w }) : { ...layout, shape });
  const setCorner = (corner) => onChange({ ...presetFace(layout), corner, size: nearestSize(width) });
  const backToCorner = () => onChange({ ...presetFace(layout), size: nearestSize(width) });
  return (
    <details className={`rec-look rec-look--${opens}`}>
      <summary>Camera</summary>
      <div className="rec-look__panel">
        <label>
          <span>Size</span>
          <input type="range" min="5" max="60" step="1" value={Math.round(width / 100)} onChange={(event) => setSize(Number(event.target.value))} aria-label="Camera size" disabled={disabled} />
        </label>
        <label>
          <span>Shape</span>
          <select value={layout.shape} onChange={(event) => setShape(event.target.value)} aria-label="Camera shape" disabled={disabled}>
            {SHAPES.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Place</span>
          <select value={free ? "free" : layout.corner} onChange={(event) => event.target.value !== "free" && setCorner(event.target.value)} aria-label="Camera position" disabled={disabled}>
            {free ? <option value="free">Where I put it</option> : null}
            {CORNERS.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="rec-look__check">
          <input type="checkbox" checked={Boolean(layout.mirror)} onChange={(event) => onChange({ ...layout, mirror: event.target.checked })} disabled={disabled} />
          <span>Mirror my picture</span>
        </label>
        {free ? (
          <button type="button" className="studio-btn studio-btn--small" onClick={backToCorner} disabled={disabled}>
            Back to a corner
          </button>
        ) : null}
        <hr />
        <label>
          <span>Look</span>
          <select value={presetOf(look)} onChange={(event) => { const preset = LOOK_PRESETS.find((item) => item.id === event.target.value); if (preset) onChange(withLook(layout, preset.look)); }} aria-label="Camera look preset" disabled={disabled}>
            {presetOf(look) === "custom" ? <option value="custom">Custom</option> : null}
            {LOOK_PRESETS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Lighting</span>
          <select value={lightOf(layout)?.id ?? "none"} onChange={(event) => onChange(withLight(layout, event.target.value))} aria-label="Lighting look" disabled={disabled} title={lightOf(layout)?.hint ?? "Choose a lighting style for the camera picture. It can be changed or removed at any time."}>
            <option value="none">None</option>
            {LIGHTS.map((light) => (
              <option key={light.id} value={light.id}>
                {light.name}
              </option>
            ))}
          </select>
        </label>
        {lightOf(layout) ? <p className="rec-look__note">{lightOf(layout).hint}</p> : null}
        {[["brightness", "Brightness"], ["contrast", "Contrast"], ["saturation", "Colour"]].map(([name, label]) => (
          <label key={name}>
            <span>{label}</span>
            <input type="range" min="50" max="150" step="2" value={look[name]} onChange={(event) => onChange(withLook(layout, { ...look, [name]: Number(event.target.value) }))} aria-label={label} disabled={disabled} />
          </label>
        ))}
      </div>
    </details>
  );
}
