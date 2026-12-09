import { useEffect, useState } from "react";
import useMediaClock from "../../hooks/useMediaClock.js";
import { formatClock } from "../../lib/recorder.js";
import AnnotationLayer from "./AnnotationLayer.jsx";
import DiagramPreview from "./DiagramPreview.jsx";
import PresenterFrame from "./PresenterFrame.jsx";

// Plays one scene's recording over its diagram. For a camera recording the video is the face,
// drawn in the chosen layout; for audio only there is just the diagram. `highlight` makes parts
// of the diagram stand out, and `onTime` reports where the playback is, so the highlight editor
// can stamp a highlight at the current moment.
export default function RecordingPlayer({ url, kind, layout, diagram, durationMs, label = "Recording", highlight = null, onTime = null, annotations = null }) {
  const [element, setElement] = useState(null);
  const clock = useMediaClock(element, durationMs);
  const total = Math.max(clock.durationMs || durationMs || 0, 1);

  useEffect(() => {
    onTime?.(clock.ms);
  }, [clock.ms]);

  const face = kind === "video" ? <video ref={setElement} src={url} playsInline preload="metadata" aria-label={`${label}, the presenter's camera`} /> : null;

  return (
    <div className="recording-player">
      <PresenterFrame layout={layout} face={face}>
        <DiagramPreview diagram={diagram} highlight={highlight} />
        <AnnotationLayer events={annotations} ms={clock.ms} />
      </PresenterFrame>
      {kind === "audio" ? <audio ref={setElement} src={url} preload="metadata" /> : null}
      {clock.failed ? (
        <p className="auth-message auth-message--error" role="alert">
          This recording couldn't be played in your browser.
        </p>
      ) : null}
      <div className="recording-player__controls">
        <button type="button" className="auth-button auth-button--ghost" onClick={clock.toggle} aria-label={clock.playing ? `Pause ${label}` : `Play ${label}`}>
          {clock.playing ? "Pause" : "Play"}
        </button>
        <label className="visually-hidden" htmlFor="recording-seek">
          Position in {label}
        </label>
        <input id="recording-seek" type="range" min="0" max={total} value={Math.min(clock.ms, total)} onChange={(event) => clock.seek(Number(event.target.value))} />
        <span className="recording-player__time" aria-hidden="true">
          {formatClock(clock.ms)} / {formatClock(total)}
        </span>
      </div>
    </div>
  );
}
