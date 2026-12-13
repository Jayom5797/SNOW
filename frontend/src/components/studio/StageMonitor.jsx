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
export default function StageMonitor({ scene, diagram, layout, lit, ms, playing, urls, onFace = null }) {
  const face = useMonitorFace(scene, ms, playing);
  const layers = scene.layers ?? [];
  const span = playWindow(scene);
  return (
    <div className="monitor" data-testid="monitor">
      <div className="monitor__screen">
        <PresenterFrame layout={layout} face={face} onFace={onFace} camera={cameraStyle(cameraLook(scene.camera, ms ?? 0, span.start, span.end))}>
          <StageLayers layers={layers} where="behind" urls={urls} ms={ms ?? 0} from={span.start} to={span.end} />
          <DiagramPreview diagram={diagram} highlight={lit} label={scene.title || "Scene"} quiet={layers.length > 0} />
          <StageLayers layers={layers} where="front" urls={urls} ms={ms ?? 0} from={span.start} to={span.end} />
        </PresenterFrame>
      </div>
    </div>
  );
}
