import { useEffect, useMemo, useRef, useState } from "react";
import { clock, exportSupport, startCapture, videoFileName } from "../../lib/exportVideo.js";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * "Export MP4": plays the whole video once, from the first scene to the last, and saves it as ONE MP4 file. The browser records the
 * player's stage and the tab's sound while it plays (see lib/exportVideo.js), so what is in the file is what is on screen:
 * transitions, motion, captions and highlights included. It runs in real time and needs the tab to stay open and in front.
 *
 * `reset()` puts the player back at the start, paused. `play()` starts it. `registerFinish(fn)` hands over the function the player
 * calls when the last scene ends. `getStage()` gives the element to record.
 */
export default function ExportPanel({ title, getStage, reset, play, registerFinish }) {
  const support = useMemo(() => exportSupport(), []);
  const [state, setState] = useState({ phase: "idle" });
  const [seconds, setSeconds] = useState(0);
  const capture = useRef(null);
  const link = useRef(null);

  useEffect(
    () => () => {
      capture.current?.cancel();
      capture.current = null;
      if (link.current) URL.revokeObjectURL(link.current);
    },
    [],
  );
  useEffect(() => {
    if (state.phase !== "recording") return undefined;
    const started = Date.now();
    const timer = setInterval(() => setSeconds((Date.now() - started) / 1000), 500);
    return () => clearInterval(timer);
  }, [state.phase]);

  async function finish() {
    await sleep(900); // a moment after the last word, so the end is not cut off
    const active = capture.current;
    if (!active) return;
    capture.current = null;
    setState({ phase: "saving" });
    const blob = await active.stop();
    if (blob.size === 0) {
      setState({ phase: "error", message: "The recording came out empty. Try again, and keep this tab in front until it finishes." });
      return;
    }
    if (link.current) URL.revokeObjectURL(link.current);
    const url = URL.createObjectURL(blob);
    link.current = url;
    const name = videoFileName(title);
    setState({ phase: "done", url, name, size: blob.size });
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
  }

  function cancel(message = "") {
    capture.current?.cancel();
    capture.current = null;
    reset();
    setState(message ? { phase: "error", message } : { phase: "idle" });
  }

  async function begin() {
    if (!support.ok || state.phase === "asking" || state.phase === "recording") return;
    setState({ phase: "asking" });
    setSeconds(0);
    reset();
    await sleep(400);
    try {
      // The player was just replaced by a paused one at the start, so the stage is looked up now and stays the same until the end.
      const active = await startCapture({ element: getStage(), mime: support.mime });
      capture.current = active;
      active.onStopped(() => cancel("Sharing was stopped, so the export was cancelled. Press Export MP4 to try again."));
      registerFinish(finish);
      setState({ phase: "recording", cropped: active.cropped, hasAudio: active.hasAudio });
      await sleep(700); // the first frame is recorded before anything moves
      play();
    } catch (error) {
      reset();
      setState({ phase: "error", message: error.message });
    }
  }

  const busy = state.phase === "asking" || state.phase === "recording" || state.phase === "saving";
  return (
    <section className="export-panel" aria-label="Export as MP4" data-testid="export-panel" data-phase={state.phase}>
      <div className="export-panel__row">
        <button type="button" className="studio-btn studio-btn--primary" onClick={begin} disabled={!support.ok || busy} data-testid="export-mp4">
          {state.phase === "done" ? "Export again" : "Export MP4"}
        </button>
        {state.phase === "recording" ? (
          <button type="button" className="studio-btn" onClick={() => cancel()} data-testid="export-cancel">
            Cancel
          </button>
        ) : null}
        {state.phase === "done" ? (
          <a className="studio-btn" href={state.url} download={state.name} data-testid="export-download">
            Download {state.name}
          </a>
        ) : null}
      </div>
      <p className="export-panel__note" role="status" aria-live="polite" data-testid="export-status">
        {!support.ok
          ? support.reason
          : state.phase === "idle"
            ? "Saves the whole video as one MP4 file. The browser asks to share this tab: choose This tab and leave sound on. It records in real time, so keep this tab in front until it ends."
            : state.phase === "asking"
              ? "Choose This tab in the browser's window, with sound on."
              : state.phase === "recording"
                ? `Recording ${clock(seconds)}. Keep this tab in front until the video ends.`
                : state.phase === "saving"
                  ? "Saving the file..."
                  : state.phase === "done"
                    ? `Saved ${state.name} (${(state.size / 1048576).toFixed(1)} MB). Your browser put it in Downloads.`
                    : state.message}
      </p>
      {state.phase === "recording" && !state.hasAudio ? <p className="export-panel__note" role="alert">No sound is being shared, so the file will have no narration. Cancel, press Export MP4 again and turn on Also share tab audio.</p> : null}
      {state.phase === "recording" && !state.cropped ? <p className="export-panel__note">This browser records the whole tab, not only the video.</p> : null}
    </section>
  );
}
