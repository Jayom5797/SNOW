import { useCallback, useEffect, useRef, useState } from "react";
import { cutAt, cutWithin } from "../lib/pauses.js";

// Chrome writes a recording made by MediaRecorder without a length, so seeking does not work
// until the browser has learned it. Asking for a time far past the end makes it find out.
function learnDuration(element, startMs = 0) {
  if (element.duration !== Infinity) return;
  const done = () => {
    if (!Number.isFinite(element.duration)) return;
    element.removeEventListener("durationchange", done);
    element.currentTime = startMs / 1000;
  };
  element.addEventListener("durationchange", done);
  element.currentTime = 1e101;
}

/**
 * Follows an <audio> or <video> element: where it is (ms), whether it is playing, and how long
 * it is. Pass the element itself (kept in state with a callback ref), so the listeners are
 * attached when it appears and removed when it goes away.
 *
 * `trim` ({start_ms, end_ms}) limits playback to a part of the recording. `ms` stays in
 * recording time (so highlights, transcript lines and pointer events line up unchanged); play
 * starts at the trim start, stops at the trim end (an "ended" event is sent so the player can
 * move on), and seeking stays inside. `startMs` and `endMs` tell the player what to draw.
 */
export default function useMediaClock(element, fallbackDurationMs = 0, trim = null, cuts = null) {
  const trimStart = trim?.start_ms ?? 0;
  const trimEnd = trim?.end_ms ?? null;
  // `cuts` are stretches the player jumps over (pauses and filler words). Compared by value so a
  // new array with the same cuts does not restart the clock.
  const cutsKey = JSON.stringify(cuts ?? []);
  const [clock, setClock] = useState({ ms: trimStart, playing: false, durationMs: fallbackDurationMs, failed: false });

  useEffect(() => {
    setClock({ ms: trimStart, playing: false, durationMs: fallbackDurationMs, failed: false });
    if (!element) return undefined;
    if (trimStart > 0) element.currentTime = trimStart / 1000;
    const cutList = JSON.parse(cutsKey);
    const read = () => {
      if (cutList.length > 0 && !element.paused && Number.isFinite(element.currentTime)) {
        const cut = cutAt(cutList, element.currentTime * 1000);
        if (cut) {
          // A jump to the very end of the file can leave the browser neither playing nor ended, so
          // a cut that reaches the end (of the file or of the trim) ends the scene here.
          const limit = trimEnd !== null ? trimEnd / 1000 : Number.isFinite(element.duration) ? element.duration : Infinity;
          if (cut.end_ms / 1000 >= limit - 0.05) {
            element.pause();
            element.currentTime = Math.min(cut.end_ms / 1000, limit);
            element.dispatchEvent(new Event("ended"));
          } else element.currentTime = cut.end_ms / 1000;
        }
      }
      if (trimEnd !== null && !element.paused && Number.isFinite(element.currentTime) && element.currentTime * 1000 >= trimEnd) {
        element.pause();
        element.currentTime = trimEnd / 1000;
        element.dispatchEvent(new Event("ended"));
      }
      setClock((current) => ({
        ...current,
        // While the browser is learning the length (see learnDuration) the position can read as
        // infinity. Keep the last sensible one until it settles.
        ms: Number.isFinite(element.currentTime) && element.currentTime < 86400 ? Math.round(element.currentTime * 1000) : current.ms,
        playing: !element.paused && !element.ended,
        durationMs: Number.isFinite(element.duration) && element.duration > 0 ? Math.round(element.duration * 1000) : fallbackDurationMs,
      }));
    };
    const onError = () => setClock((current) => ({ ...current, playing: false, failed: true }));
    const events = ["play", "pause", "ended", "seeked", "timeupdate", "durationchange", "loadedmetadata"];
    events.forEach((name) => element.addEventListener(name, read));
    element.addEventListener("error", onError);
    element.addEventListener("loadedmetadata", () => learnDuration(element, trimStart), { once: true });
    // timeupdate only fires about four times a second, which is too coarse for highlights.
    const timer = setInterval(() => {
      if (!element.paused && !element.ended) read();
    }, cutList.length > 0 ? 30 : 100);
    read();
    return () => {
      events.forEach((name) => element.removeEventListener(name, read));
      element.removeEventListener("error", onError);
      clearInterval(timer);
    };
  }, [element, fallbackDurationMs, trimStart, trimEnd, cutsKey]);

  const seek = useCallback(
    (ms) => {
      if (!element) return;
      const upper = trimEnd ?? Infinity;
      const target = Math.min(Math.max(ms, trimStart), upper);
      element.currentTime = target / 1000;
      setClock((current) => ({ ...current, ms: target }));
    },
    [element, trimStart, trimEnd],
  );
  const toggle = useCallback(() => {
    if (!element) return;
    if (element.paused || element.ended) {
      // At the end of the playing part (or before its start), play from its start.
      const at = element.currentTime * 1000;
      if (trim && (at < trimStart || at >= (trimEnd ?? Infinity) - 50)) element.currentTime = trimStart / 1000;
      const inside = cutAt(JSON.parse(cutsKey), element.currentTime * 1000);
      if (inside) element.currentTime = inside.end_ms / 1000;
      element.play().catch(() => {});
    } else element.pause();
  }, [element, trimStart, trimEnd, cutsKey]);
  const endMs = trimEnd === null ? clock.durationMs : Math.min(trimEnd, clock.durationMs || trimEnd);
  const list = JSON.parse(cutsKey);
  // Time that is skipped before the position, and in the whole playing part, so a display can show the time that is actually heard.
  const skipped = cutWithin(list, trimStart, clock.ms);
  const cutTotal = cutWithin(list, trimStart, endMs || clock.durationMs || 0);
  return { ...clock, startMs: trimStart, endMs, skipped, cutTotal, seek, toggle };
}
