import { Link, useParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import TourPlayer from "../components/tours/TourPlayer.jsx";
import useTourPlayback from "../hooks/useTourPlayback.js";

function Preview({ tourId }) {
  const playback = useTourPlayback(tourId);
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
        This is a preview of your draft, visible only to you. <Link to={`/tours/${tourId}`}>Back to editing</Link>
      </p>
      <TourPlayer title={playback.title} tourKey={tourId} scenes={playback.scenes} files={playback.files} onSceneShown={playback.loadMedia} />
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
