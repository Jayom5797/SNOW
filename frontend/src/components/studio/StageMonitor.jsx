import { useEffect, useRef, useState } from "react";
import { playableRecording } from "../../lib/recordings.js";
import DiagramPreview from "../tours/DiagramPreview.jsx";
import PresenterFrame from "../tours/PresenterFrame.jsx";
import StageLayers from "./StageLayers.jsx";
import { cameraLook, cameraStyle } from "../../lib/motion.js";
import { playWindow } from "../../lib/timeline.js";

// The presenter's camera for the monitor. It has no sound (the timeline plays the narration) and follows the playhead:
// it plays while the timeline plays, and sits on the frame under the playhead when it is paused or scrubbed.
function useMonitorFace(scene, ms, playing) {
  const recording = scene?.recording ?? null;
  const [url, setUrl] = useState(null);
  const video = useRef(null);
  useEffect(() => {
    setUrl(null);
    if (!recording || recording.kind !== "video") return undefined;
    let stale = false;
    let release = () => {};
    playableRecording(recording.id).then((result) => {
      if (stale) {
        if (result.ok) result.release();
        return;
      }
      if (result.ok && result.kind === "video") {
        release = result.release;
        setUrl(result.url);
      }
    });
    return () => {
      stale = true;
      release();
    };
  }, [recording?.id, recording?.kind]);
  useEffect(() => {
    const element = video.current;
    if (!element || !url) return;
    const at = (ms ?? 0) / 1000;
    if (playing) {
      if (element.paused) element.play().catch(() => {});
      if (Math.abs(element.currentTime - at) > 0.4) element.currentTime = at;
    } else {
      element.pause();
      if (Math.abs(element.currentTime - at) > 0.05) element.currentTime = at;
    }
  }, [url, ms, playing]);
  return url ? <video key={url} ref={video} src={url} muted playsInline preload="auto" aria-label="The presenter's camera" /> : null;
}

/**
 * What a viewer will see at the playhead, drawn the way the player draws it: the diagram with the part being
 * discussed lit, the text and pictures, the presenter's camera in the chosen corner. It is a 16 by 9 screen
 * centred in the stage, like the monitor of a video editor. Nothing here can be changed; the Edit view is for that.
 */
export default function StageMonitor({ scene, diagram, layout, lit, ms, playing, urls, onFace = null, onTogglePlay = null, onPlayAll = null }) {
  const face = useMonitorFace(scene, ms, playing);
  const layers = scene.layers ?? [];
  const span = playWindow(scene);
  // Paused at the very start of the scene, lines are shown settled so the scene is not blank; elsewhere the monitor shows the playhead as it is.
  const poster = !playing && (ms ?? 0) <= span.start + 150;
  return (
    <div className="monitor" data-testid="monitor">
      <div className="monitor__screen">
        <PresenterFrame layout={layout} face={face} onFace={onFace} camera={scene.camera ? cameraStyle(cameraLook(scene.camera, ms ?? 0, span.start, span.end)) : null}>
          <StageLayers layers={layers} where="behind" settled={poster} urls={urls} ms={ms ?? 0} from={span.start} to={span.end} />
          <DiagramPreview diagram={diagram} highlight={lit} label={scene.title || "Scene"} quiet={layers.length > 0} />
          <StageLayers layers={layers} where="front" settled={poster} urls={urls} ms={ms ?? 0} from={span.start} to={span.end} />
        </PresenterFrame>
      </div>
      <div className="monitor__controls" role="group" aria-label="Play">
        <button type="button" className="monitor__btn" onClick={onTogglePlay ?? undefined} disabled={!onTogglePlay || !scene.recording} aria-pressed={Boolean(playing)} title={scene.recording ? (playing ? "Pause this scene" : "Play this scene") : "This scene has no recording to play. Play all plays every scene."} data-testid="monitor-play">
          <svg viewBox="0 0 24 24" aria-hidden="true">{playing ? <path d="M8 5v14M16 5v14" /> : <path d="M7 4.5v15l12-7.5z" />}</svg>
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" className="monitor__btn" onClick={onPlayAll ?? undefined} disabled={!onPlayAll} title="Play the whole video from the first scene" data-testid="monitor-play-all">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4.5v15l9-7.5zM13 4.5v15l9-7.5z" /></svg>
          Play all
        </button>
      </div>
    </div>
  );
}
