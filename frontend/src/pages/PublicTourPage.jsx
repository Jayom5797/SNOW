import { publicPlayableRecording } from "../lib/recordings.js";
import { Link, useParams } from "react-router-dom";
import PageShell from "../components/PageShell.jsx";
import TourPlayer from "../components/tours/TourPlayer.jsx";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import { usePinSender } from "../hooks/useFeedback.js";
import useViewCounts from "../hooks/useViewCounts.js";
import usePublishedTour from "../hooks/usePublishedTour.js";
import { formatDate } from "../lib/account.js";

// The page a share link opens. No sign-in. A tour that is private, deleted, or never published
// looks exactly like a link that was mistyped, so nobody can tell which it was.
export default function PublicTourPage() {
  const { slug } = useParams();
  const tour = usePublishedTour(slug);
  const feedback = usePinSender(slug, tour.published?.version ?? 0);
  const counting = new URLSearchParams(window.location.search).get("render") !== "1";
  const onWatch = useViewCounts({ slug, ready: tour.status === "ready" && counting });
  useDocumentTitle(tour.published?.title ?? "Tour");
  if (new URLSearchParams(window.location.search).get("render") === "1") {
    // ?render=1 shows only the stage, at a fixed size, for the video export tool (backend/scripts/export-tour.mjs).
    return (
      <div className="render-root">
        {tour.status === "ready" ? <TourPlayer renderMode title={tour.published.title} tourKey={`render-${slug}`} scenes={tour.scenes} files={tour.files} transition={tour.transition} captionStyle={tour.captionStyle} publicFilesUrl={`/api/public/tours/${slug}/file`} onSceneShown={tour.loadMedia} resolveImage={(id) => publicPlayableRecording(slug, id)} /> : <p role="status">{tour.status === "loading" ? "Loading" : "Unavailable"}</p>}
      </div>
    );
  }

  return (
    <PageShell>
      <main id="main" tabIndex={-1} className="public-tour">
        {tour.status === "loading" ? <p role="status">Loading the tour...</p> : null}
        {tour.status === "error" ? (
          <div role="alert">
            <p>The tour didn't load. Check your connection and reload the page.</p>
          </div>
        ) : null}
        {tour.status === "missing" ? (
          <div className="acct-empty" role="alert">
            <h1>This tour isn't available</h1>
            <p>The link may be wrong, or the creator may have made the tour private or removed it.</p>
            <p>
              <Link to="/">Go to SNOW</Link>
            </p>
          </div>
        ) : null}
        {tour.status === "ready" ? (
          <>
            <p className="public-tour__meta">
              Version {tour.published.version}, published {formatDate(tour.published.published_at)}. Made with <Link to="/">SNOW</Link>. Views are counted without identifying you.
            </p>
            <TourPlayer onWatch={onWatch} headingLevel="h1" title={tour.published.title} tourKey={`published-${slug}`} scenes={tour.scenes} files={tour.files} transition={tour.transition} captionStyle={tour.captionStyle} publicFilesUrl={`/api/public/tours/${slug}/file`} onSceneShown={tour.loadMedia} resolveImage={(id) => publicPlayableRecording(slug, id)} feedback={feedback} chapters={new URLSearchParams(window.location.search).get("chapters") === "1"} />
          </>
        ) : null}
      </main>
    </PageShell>
  );
}
