import { useRef, useState } from "react";
import useTourPlayback from "../../hooks/useTourPlayback.js";
import TourPlayer from "../tours/TourPlayer.jsx";
import ExportPanel from "./ExportPanel.jsx";
import ModalPanel from "./ModalPanel.jsx";

/**
 * "Play all" in the studio: the whole video from the first scene to the last, in a window over the studio, the way a viewer
 * sees it (one progress bar, transitions, captions). It reads the saved draft, so a change made a second ago is already in it.
 * Under it, "Export MP4" saves that same run as one video file. Escape or the Close button goes back to the studio exactly where it was.
 */
export default function PlayAllModal({ tourId, onClose }) {
  const playback = useTourPlayback(tourId);
  // Changing the key starts the player again from the first scene, paused unless `autoPlay`. Raising `signal` presses Play on the same
  // player without replacing it, which matters for the export: the recording is cropped to the stage element, so it must not be replaced.
  const [run, setRun] = useState({ key: 0, autoPlay: true, signal: 0 });
  const root = useRef(null);
  const finish = useRef(null);
  return (
    <ModalPanel label="Play the whole video" onClose={onClose} wide>
      <div className="play-all" data-testid="play-all" ref={root}>
        <div className="play-all__bar">
          <h2>Play all</h2>
          <button type="button" className="studio-btn studio-btn--small" onClick={onClose}>
            Close
          </button>
        </div>
        {playback.status === "loading" ? <p role="status">Loading the video...</p> : null}
        {playback.status === "missing" || playback.status === "error" ? (
          <p role="alert">The video didn't load. Close this window and try again.</p>
        ) : null}
        {playback.status === "ready" && playback.scenes.length === 0 ? <p>This tour has no scenes yet. Add one first.</p> : null}
        {playback.status === "ready" && playback.scenes.length > 0 ? (
          <>
            <TourPlayer
              key={run.key}
              title={playback.title}
              tourKey={tourId}
              scenes={playback.scenes}
              files={playback.files}
              onSceneShown={playback.loadMedia}
              transition={playback.transition}
              captionStyle={playback.captionStyle}
              chapters={false}
              autoPlay={run.autoPlay}
              playSignal={run.signal}
              onFinished={() => finish.current?.()}
            />
            <ExportPanel
              title={playback.title}
              getStage={() => root.current?.querySelector(".player__stage")}
              reset={() => setRun((current) => ({ key: current.key + 1, autoPlay: false, signal: 0 }))}
              play={() => setRun((current) => ({ ...current, signal: current.signal + 1 }))}
              registerFinish={(fn) => {
                finish.current = fn;
              }}
            />
          </>
        ) : null}
      </div>
    </ModalPanel>
  );
}
