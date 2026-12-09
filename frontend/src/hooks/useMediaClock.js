import { useCallback, useEffect, useRef, useState } from "react";

// Chrome writes a recording made by MediaRecorder without a length, so seeking does not work
// until the browser has learned it. Asking for a time far past the end makes it find out.
function learnDuration(element) {
  if (element.duration !== Infinity) return;
  const done = () => {
    if (!Number.isFinite(element.duration)) return;
    element.removeEventListener("durationchange", done);
    element.currentTime = 0;
  };
  element.addEventListener("durationchange", done);
  element.currentTime = 1e101;
}

/**
 * Follows an <audio> or <video> element: where it is (ms), whether it is playing, and how long
 * it is. Pass the element itself (kept in state with a callback ref), so the listeners are
 * attached when it appears and removed when it goes away.
 */
export default function useMediaClock(element, fallbackDurationMs = 0) {
  const [clock, setClock] = useState({ ms: 0, playing: false, durationMs: fallbackDurationMs, failed: false });

  useEffect(() => {
    setClock({ ms: 0, playing: false, durationMs: fallbackDurationMs, failed: false });
    if (!element) return undefined;
    const read = () =>
      setClock((current) => ({
        ...current,
        // While the browser is learning the length (see learnDuration) the position can read as
        // infinity. Keep the last sensible one until it settles.
        ms: Number.isFinite(element.currentTime) && element.currentTime < 86400 ? Math.round(element.currentTime * 1000) : current.ms,
        playing: !element.paused && !element.ended,
        durationMs: Number.isFinite(element.duration) && element.duration > 0 ? Math.round(element.duration * 1000) : fallbackDurationMs,
      }));
    const onError = () => setClock((current) => ({ ...current, playing: false, failed: true }));
    const events = ["play", "pause", "ended", "seeked", "timeupdate", "durationchange", "loadedmetadata"];
    events.forEach((name) => element.addEventListener(name, read));
    element.addEventListener("error", onError);
    element.addEventListener("loadedmetadata", () => learnDuration(element), { once: true });
    // timeupdate only fires about four times a second, which is too coarse for highlights.
    const timer = setInterval(() => {
      if (!element.paused && !element.ended) read();
    }, 100);
    read();
    return () => {
      events.forEach((name) => element.removeEventListener(name, read));
      element.removeEventListener("error", onError);
      clearInterval(timer);
    };
  }, [element, fallbackDurationMs]);

  const seek = useCallback(
    (ms) => {
      if (!element) return;
      element.currentTime = Math.max(0, ms) / 1000;
      setClock((current) => ({ ...current, ms: Math.max(0, ms) }));
    },
    [element],
  );
  const toggle = useCallback(() => {
    if (!element) return;
    if (element.paused || element.ended) element.play().catch(() => {});
    else element.pause();
  }, [element]);
  return { ...clock, seek, toggle };
}
