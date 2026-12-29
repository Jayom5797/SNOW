import { useEffect, useMemo, useRef, useState } from "react";
import { FRAME_FPS, SANDBOX_ATTRIBUTE, SANDBOX_URL, isFrameMessage, pictureAsDataUrl, sceneMessage, shownFrame } from "../../lib/sceneSandbox.js";

// A designed scene in the editor (task 50). The scene was written as code by a model, so its code never runs in this page: it runs in the
// sandbox page inside an iframe that has no cookies, no storage and no network (lib/sceneSandbox.js says how). This component only owns
// the frame: it hands it the scene, then the playhead, and shows what the frame reports. If the frame fails, the scene's ordinary version
// (its layers) is shown instead, through `fallback`, so the editor is never blank.
//   status   "loading" until the frame is ready, "ready", or "failed" with a message
export default function SandboxedScene({ composition, pictureUrls, durationMs, ms, poster = false, index = 1, count = 1, style = null, onStatus, fallback = null }) {
  const frameRef = useRef(null);
  const [status, setStatus] = useState({ state: "loading", message: "" });
  const [images, setImages] = useState({});
  // The scene is only sent once its pictures have been read (or have failed): sent earlier, its code would run with no picture to draw.
  const [settledFor, setSettledFor] = useState(null);
  const loaded = settledFor === composition;
  const loadedRef = useRef(false);
  loadedRef.current = loaded;
  const latest = useRef({ ms, durationMs, poster });
  latest.current = { ms, durationMs, poster };

  // The pictures the scene uses, as data addresses: the frame has an opaque origin and could not fetch the site's own files.
  useEffect(() => {
    let stale = false;
    const wanted = Object.values(composition.pictures ?? {}).map((item) => item.asset);
    Promise.all(
      wanted.map(async (asset) => {
        const url = pictureUrls?.get?.(asset)?.url ?? pictureUrls?.[asset];
        return [asset, url ? await pictureAsDataUrl(url) : null];
      }),
    ).then((pairs) => {
      if (stale) return;
      setImages(Object.fromEntries(pairs.filter(([, url]) => url)));
      setSettledFor(composition);
    });
    return () => {
      stale = true;
    };
  }, [composition, pictureUrls]);

  // Stored code that is damaged (not the base64 the tour format requires) is never sent to run: the scene shows its simple version instead.
  const message = useMemo(() => {
    try {
      return sceneMessage({ composition, pictures: images, durationMs, index, count, style });
    } catch (error) {
      return { broken: String(error?.message ?? error) };
    }
  }, [composition, images, durationMs, index, count, style]);
  const send = (payload) => {
    if (payload?.broken) return;
    frameRef.current?.contentWindow?.postMessage(payload, "*");
  };

  // Listen to the frame, and only the frame.
  useEffect(() => {
    const onMessage = (event) => {
      if (!isFrameMessage(event, frameRef.current?.contentWindow)) return;
      if (event.data.type === "ready") {
        if (loadedRef.current) send(message);
        send({ type: "frame", frame: shownFrame(latest.current) });
        setStatus({ state: "ready", message: "" });
      } else if (event.data.type === "error") setStatus({ state: "failed", message: event.data.message });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [message]);

  useEffect(() => {
    if (message.broken) setStatus({ state: "failed", message: message.broken });
  }, [message]);
  useEffect(() => {
    onStatus?.(status);
  }, [status, onStatus]);

  // A changed scene or picture goes to a frame that is already running; the playhead goes on every change.
  useEffect(() => {
    if (status.state === "ready" && loaded) send(message);
  }, [message, status.state, loaded]);
  useEffect(() => {
    if (status.state === "ready") send({ type: "frame", frame: shownFrame({ ms, durationMs, poster }) });
  }, [ms, durationMs, poster, status.state]);

  if (status.state === "failed" && fallback) return fallback;
  return (
    <div className="sandboxed-scene" data-testid="sandboxed-scene" data-state={status.state} data-fps={FRAME_FPS}>
      <iframe ref={frameRef} title="The designed scene" src={SANDBOX_URL} sandbox={SANDBOX_ATTRIBUTE} referrerPolicy="no-referrer" loading="eager" tabIndex={-1} />
      {status.state === "loading" ? (
        <p className="sandboxed-scene__note" role="status">
          Drawing the designed scene
        </p>
      ) : null}
    </div>
  );
}
