import useTourPlayback from "../../hooks/useTourPlayback.js";
import TourPlayer from "../tours/TourPlayer.jsx";
import ModalPanel from "./ModalPanel.jsx";
/**
 * "Play all" in the studio: the whole video from the first scene to the last, in a window over the studio, the way a viewer
 * sees it (one progress bar, transitions, captions). It reads the saved draft, so a change made a second ago is already in it.
 * Escape or the Close button goes back to the studio exactly where it was. Saving the video as a file is the Export button.
 */
export default function PlayAllModal({ tourId, onClose }) {
  const playback = useTourPlayback(tourId);
  return (
    <ModalPanel label="Play the whole video" onClose={onClose} wide>
      <div className="play-all" data-testid="play-all">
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
          <TourPlayer
            title={playback.title}
            tourKey={tourId}
            scenes={playback.scenes}
            files={playback.files}
            onSceneShown={playback.loadMedia}
            transition={playback.transition}
            captionStyle={playback.captionStyle}
            chapters={false}
            autoPlay
          />
        ) : null}
      </div>
    </ModalPanel>
  );
}
