import { useEffect, useRef, useState } from "react";
import { formatClock } from "../../lib/recorder.js";
import DiagramPreview from "./DiagramPreview.jsx";
import PresenterFrame from "./PresenterFrame.jsx";

// Plays one scene's recording over its diagram. For a camera recording the video is the face,
// drawn in the chosen layout; for audio only there is just the diagram. The controls are our
// own so they work the same for both, and the player (task 11) can reuse this component.
export default function RecordingPlayer({ url, kind, layout, diagram, durationMs, label = "Recording" }) {
  const media = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const total = Math.max(durationMs || 0, 1);

  useEffect(() => {
    setPlaying(false);
    setPosition(0);
  }, [url]);

  function toggle() {
    const element = media.current;
    if (!element) return;
    if (element.paused) element.play().catch(() => setPlaying(false));
    else element.pause();
  }

  const handlers = {
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onEnded: () => {
      setPlaying(false);
      setPosition(0);
    },
    onTimeUpdate: (event) => setPosition(Math.round(event.currentTarget.currentTime * 1000)),
  };

  const face = kind === "video" ? <video ref={media} src={url} playsInline preload="metadata" aria-label={`${label}, the presenter's camera`} {...handlers} /> : null;

  return (
    <div className="recording-player">
      <PresenterFrame layout={layout} face={face}>
        <DiagramPreview diagram={diagram} />
      </PresenterFrame>
      {kind === "audio" ? <audio ref={media} src={url} preload="metadata" {...handlers} /> : null}
      <div className="recording-player__controls">
        <button type="button" className="auth-button auth-button--ghost" onClick={toggle} aria-label={playing ? `Pause ${label}` : `Play ${label}`}>
          {playing ? "Pause" : "Play"}
        </button>
        <label className="visually-hidden" htmlFor="recording-seek">
          Position in {label}
        </label>
        <input
          id="recording-seek"
          type="range"
          min="0"
          max={total}
          value={Math.min(position, total)}
          onChange={(event) => {
            const value = Number(event.target.value);
            setPosition(value);
            if (media.current) media.current.currentTime = value / 1000;
          }}
        />
        <span className="recording-player__time" aria-hidden="true">
          {formatClock(position)} / {formatClock(total)}
        </span>
      </div>
    </div>
  );
}
