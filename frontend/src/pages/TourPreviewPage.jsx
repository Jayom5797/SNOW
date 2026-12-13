import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { returnFrom, returnLabel } from "../lib/nav.js";
import AccountLayout from "../components/account/AccountLayout.jsx";
import TourPlayer from "../components/tours/TourPlayer.jsx";
import { useFeedbackPins } from "../hooks/useFeedback.js";
import useTourPlayback from "../hooks/useTourPlayback.js";

function Preview({ tourId }) {
  const playback = useTourPlayback(tourId);
  const feedback = useFeedbackPins(tourId);
  const [params] = useSearchParams();
  const { search } = useLocation();
  // Back goes to where the preview was opened from (the studio, on the scene that was open), or to the video.
  const back = returnFrom(search) ?? `/tours/${tourId}`;
  if (playback.status === "loading") return <p className="acct-notice" role="status">Loading the tour...</p>;
  if (playback.status === "missing" || playback.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>{playback.status === "missing" ? "That tour wasn't found. It may belong to another account, or it was deleted." : "The tour didn't load. Check your connection and try again."}</p>
        <Link to="/tours">Back to your tours</Link>
      </div>
    );
  }
  return (
    <>
      <p className="acct-note">
        This is a preview of your draft, visible only to you. <Link to={back} data-testid="preview-back">{returnFrom(search) ? returnLabel(back) : "Back to editing"}</Link>
      </p>
      <TourPlayer
        title={playback.title}
        tourKey={tourId}
        scenes={playback.scenes}
        files={playback.files}
        transition={playback.transition}
        captionStyle={playback.captionStyle}
        onSceneShown={playback.loadMedia}
        pins={feedback.pins}
        chapters={params.get("chapters") === "1"}
        backHref={back}
        editHref={(scene) => `/tours/${tourId}?scene=${encodeURIComponent(scene.key)}`}
        initialIndex={Math.max(0, playback.scenes.findIndex((scene) => scene.key === params.get("scene")))}
      />
    </>
  );
}

export default function TourPreviewPage() {
  const { id } = useParams();
  return (
    <AccountLayout title="Preview" intro="Watch the tour the way a viewer will.">
      {() => <Preview tourId={id} />}
    </AccountLayout>
  );
}
