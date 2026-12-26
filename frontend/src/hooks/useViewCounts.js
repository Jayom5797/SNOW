import { useCallback, useEffect, useRef } from "react";
import { createTracker, sendEvents } from "../lib/viewCounts.js";

/**
 * Counts one visit to a published video, anonymously (lib/viewCounts.js says what is sent). Returns `onWatch`, which the player calls
 * with where it is. When the page is hidden, closed or left, the seconds watched and where the viewer stopped are sent once.
 */
export default function useViewCounts({ slug, ready }) {
  const tracker = useRef(null);
  const leaving = useRef(false);
  useEffect(() => {
    if (!ready || !slug) return undefined;
    const current = createTracker();
    tracker.current = current;
    leaving.current = false;
    sendEvents(slug, current.open());
    const leave = () => {
      if (leaving.current) return;
      leaving.current = true;
      sendEvents(slug, current.leave());
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") leave();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", onHide);
      leave();
      tracker.current = null;
    };
  }, [slug, ready]);
  return useCallback(
    (state) => {
      if (!tracker.current || leaving.current) return;
      const events = tracker.current.update(state);
      if (events.length) sendEvents(slug, events);
    },
    [slug],
  );
}
