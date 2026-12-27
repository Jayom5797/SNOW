import { useEffect, useRef, useState } from "react";
import { playableRecording } from "../../lib/recordings.js";
// The presenter's camera for the monitor. It has no sound (the timeline plays the narration) and follows the playhead:
// it plays while the timeline plays, and sits on the frame under the playhead when it is paused or scrubbed.
export default function useMonitorFace(scene, ms, playing, enabled = true) {
  const recording = scene?.recording ?? null;
  const [url, setUrl] = useState(null);
  const video = useRef(null);
  useEffect(() => {
    setUrl(null);
    if (!enabled || !recording || recording.kind !== "video") return undefined;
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
  }, [recording?.id, recording?.kind, enabled]);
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
