import { CAMERA_LIMITS } from "../../../../shared/tour-schema.js";
import { setSceneCamera } from "../../lib/layers.js";
import { CAMERA_CHOICES } from "../../lib/motion.js";

/**
 * A slow move of the whole scene picture (diagram and layers) for as long as the scene plays: a push in, a pull out or a pan.
 * It belongs to the selected scene. Goes through the tour's own edit, so Undo works.
 */
export default function CameraPanel({ scene, change, disabled }) {
  const move = scene.camera?.move ?? "";
  const amount = scene.camera?.amount ?? CAMERA_LIMITS.defaultAmount;
  return (
    <section className="transition-panel" aria-labelledby="camera-title" data-testid="camera-panel">
      <h3 id="camera-title">Camera move</h3>
      <label htmlFor="camera-move">Slow move over this scene</label>
      <select id="camera-move" value={move} disabled={disabled} onChange={(event) => change((current) => setSceneCamera(current, event.target.value, amount), "camera")}>
        {CAMERA_CHOICES.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
      {move ? (
        <>
          <label htmlFor="camera-amount">How far: {amount} percent</label>
          <input id="camera-amount" type="range" min={CAMERA_LIMITS.min} max={CAMERA_LIMITS.max} step={1} value={amount} disabled={disabled} onChange={(event) => change((current) => setSceneCamera(current, move, Number(event.target.value)), "camera")} />
        </>
      ) : null}
      <p className="acct-note">It plays in the preview, the player and the video.</p>
    </section>
  );
}
