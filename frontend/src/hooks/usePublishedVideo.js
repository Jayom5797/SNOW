import { useEffect, useState } from "react";
import { publicFetch } from "../lib/api.js";
/**
 * The video file a share link plays: made by the exporter when the creator publishes, kept next to that version. Asked once the tour has
 * loaded. A video made for an older version is never used (the address only answers for the newest version, and the version is
 * compared with the one on the page).
 *
 * status: "checking", "ready" (`url` and `version`), "none" (not made yet, too long to draw, or the lookup failed: the page draws the
 * tour live instead, which is exactly what it did before there were video files).
 */
export default function usePublishedVideo(slug, version, ready) {
  const [state, setState] = useState({ status: "checking", url: null, version: null });
  useEffect(() => {
    if (!ready || !slug) return undefined;
    let stale = false;
    setState({ status: "checking", url: null, version: null });
    publicFetch(`/api/public/tours/${slug}/video`).then((answer) => {
      if (stale) return;
      if (answer.ok && typeof answer.data?.url === "string" && answer.data.version === version) setState({ status: "ready", url: answer.data.url, version });
      else setState({ status: "none", url: null, version: null });
    });
    return () => {
      stale = true;
    };
  }, [slug, version, ready]);
  return state;
}
