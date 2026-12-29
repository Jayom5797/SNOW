import { useState } from "react";
import useTourPlayback from "../../hooks/useTourPlayback.js";
import TourPlayer from "../tours/TourPlayer.jsx";
import ModalPanel from "./ModalPanel.jsx";
import VideoPreview from "./VideoPreview.jsx";
/**
 * "Play all" in the studio: the whole video from the first scene to the last, in a window over the studio, the way a viewer
 * sees it (one progress bar, transitions, captions). It reads the saved draft, so a change made a second ago is already in it.
 * Escape or the Close button goes back to the studio exactly where it was. Saving the video as a file is the Export button.
 * Two views: the video (what the export draws, with the camera, pointer and captions) and the player (the interactive one, with the
 * code inspector).
 */
export default function PlayAllModal({ tourId, onClose }) {
  const playback = useTourPlayback(tourId);
  // The whole video as the export draws it (Remotion) opens first; the interactive player is one button away.
  const [view, setView] = useState("video");
  return (
    <ModalPanel label="Play the whole video" onClose={onClose} wide>
      <div className="play-all" data-testid="play-all">
        <div className="play-all__bar">
          <h2>Play all</h2>
          <div role="group" aria-label="View" className="play-all__views">
            <button type="button" className="studio-btn studio-btn--small" aria-pressed={view === "video"} onClick={() => setView("video")} title="The video as the export draws it">
              Video
            </button>
            <button type="button" className="studio-btn studio-btn--small" aria-pressed={view === "player"} onClick={() => setView("player")} title="The interactive player, with the code behind the diagram">
              Player
            </button>
          </div>
          <button type="button" className="studio-btn studio-btn--small" onClick={onClose}>
            Close
          </button>
        </div>
        {playback.status === "loading" ? <p role="status">Loading the video...</p> : null}
        {playback.status === "missing" || playback.status === "error" ? (
          <p role="alert">The video didn't load. Close this window and try again.</p>
        ) : null}
        {playback.status === "ready" && playback.scenes.length === 0 ? <p>This tour has no scenes yet. Add one first.</p> : null}
        {playback.status === "ready" && playback.scenes.length > 0 && view === "video" ? (
          <VideoPreview title={playback.title} scenes={playback.scenes} transition={playback.transition} captionStyle={playback.captionStyle} style={playback.style} autoPlay />
        ) : null}
        {playback.status === "ready" && playback.scenes.length > 0 && view === "player" ? (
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
