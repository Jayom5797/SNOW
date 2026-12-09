import { useEffect, useMemo, useRef, useState } from "react";
import { PRESENTER_OPTIONS } from "../../../../shared/tour-schema.js";
import useRecorder from "../../hooks/useRecorder.js";
import { PEN_COLORS, createAnnotationRecorder, sanitizeAnnotations } from "../../lib/annotations.js";
import { backend } from "../../lib/backend.js";
import { MAX_RECORD_MS, formatClock } from "../../lib/recorder.js";
import { deleteRecording, playableRecording, saveRecording } from "../../lib/recordings.js";
import AnnotationCapture from "./AnnotationCapture.jsx";
import DiagramPreview from "./DiagramPreview.jsx";
import PresenterFrame from "./PresenterFrame.jsx";
import RecordingPlayer from "./RecordingPlayer.jsx";

const SHAPE_LABELS = { round: "Round", rounded: "Rounded square", rectangle: "Rectangle" };
const CORNER_LABELS = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right", side: "Beside the diagram" };
const SIZE_LABELS = { small: "Small", medium: "Medium", large: "Large" };

// The live picture from the camera, shown while getting ready and while recording.
function SelfView({ stream }) {
  const element = useRef(null);
  useEffect(() => {
    if (element.current) element.current.srcObject = stream;
  }, [stream]);
  return <video ref={element} autoPlay muted playsInline aria-label="Your camera, as viewers will see it" />;
}

function LayoutControls({ layout, onChange, onApplyToTour }) {
  const set = (field) => (event) => onChange({ ...layout, [field]: field === "mirror" ? event.target.checked : event.target.value });
  return (
    <fieldset className="layout-controls">
      <legend>Where your face appears</legend>
      <p className="acct-note">This only changes how the video is drawn. You can change it after recording.</p>
      <div className="layout-controls__grid">
        {[
          ["shape", "Shape", SHAPE_LABELS],
          ["corner", "Position", CORNER_LABELS],
          ["size", "Size", SIZE_LABELS],
        ].map(([field, label, names]) => (
          <div className="auth-field" key={field}>
            <label htmlFor={`layout-${field}`}>{label}</label>
            <select id={`layout-${field}`} value={layout[field]} onChange={set(field)}>
              {PRESENTER_OPTIONS[field].map((option) => (
                <option key={option} value={option}>
                  {names[option]}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <label className="layout-controls__check">
        <input type="checkbox" checked={layout.mirror} onChange={set("mirror")} /> Flip the picture left to right, like a mirror
      </label>
      <button type="button" className="auth-button auth-button--ghost" onClick={onApplyToTour}>
        Use this layout for every scene in this tour
      </button>
    </fieldset>
  );
}

/**
 * Recording one scene. It shows the confirmed diagram while you talk, offers audio only or audio
 * and camera, lets you choose where your face appears, and saves the take to storage.
 *
 * `onSaved(recording)` and `onRemoved()` update the scene. A new take replaces the old recording
 * only after it has been saved, so a failed upload never loses the one you had.
 */
export default function RecordPanel({ tourId, scene, diagram, layout, onLayout, onApplyLayoutToTour, onSaved, onRemoved, highlight = null, onTime = null, sharedWith = 0 }) {
  const recorder = useRecorder();
  const { state, stream, take, level } = recorder;
  const [wantCamera, setWantCamera] = useState(false);
  const [saved, setSaved] = useState({ status: "idle" });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // The presenter's pointer, clicks and pen: recorded with the take and replayed with it.
  const [pointing, setPointing] = useState(true);
  const [tool, setTool] = useState("pointer");
  const [color, setColor] = useState(PEN_COLORS[0].value);
  const annotations = useRef(createAnnotationRecorder());
  const [annotationNote, setAnnotationNote] = useState("");
  const takeAnnotations = useMemo(() => (take ? sanitizeAnnotations(annotations.current.finish()) : []), [take]);
  const recording = scene.recording;

  // The scene's existing recording, ready to play.
  const recordingId = recording?.id ?? null;
  useEffect(() => {
    setSaved({ status: "idle" });
    if (!recordingId) return undefined;
    let stale = false;
    let release = () => {};
    setSaved({ status: "loading" });
    playableRecording(recordingId).then((result) => {
      if (stale) {
        if (result.ok) result.release();
        return;
      }
      if (result.ok) {
        release = result.release;
        setSaved({ status: "ready", url: result.url, kind: result.kind });
      } else setSaved({ status: "error", message: result.message });
    });
    return () => {
      stale = true;
      release();
    };
  }, [recordingId]);

  // The pointer and pen events of the saved recording, if it has any.
  const [savedAnnotations, setSavedAnnotations] = useState([]);
  useEffect(() => {
    setSavedAnnotations([]);
    if (!recordingId) return undefined;
    let stale = false;
    backend.from("recording_annotations").select("data").eq("recording_id", recordingId).maybeSingle().then(({ data }) => {
      if (!stale && data) setSavedAnnotations(sanitizeAnnotations(data.data));
    });
    return () => {
      stale = true;
    };
  }, [recordingId]);

  async function save() {
    if (!take) return;
    recorder.setPhase({ type: "upload" });
    const result = await saveRecording({ tourId, sceneKey: scene.key, blob: take.blob, kind: take.kind, mime: take.mime, durationMs: take.durationMs });
    if (!result.ok) {
      recorder.setPhase({ type: "upload-failed", message: result.message });
      return;
    }
    // The pointer and pen go with the take. If they cannot be saved the recording still stands.
    setAnnotationNote("");
    const data = pointing ? annotations.current.finish() : null;
    if (data) {
      const stored = await backend.from("recording_annotations").insert({ recording_id: result.recording.id, data });
      if (stored.error) setAnnotationNote("The recording was saved, but your pointer and drawing couldn't be. They won't show to viewers.");
    }
    const previous = recording?.id;
    onSaved(result.recording);
    // A recording another scene still plays (after a split) stays in storage.
    if (previous && sharedWith === 0) deleteRecording(previous);
    recorder.close();
  }

  async function remove() {
    setConfirmingDelete(false);
    const previous = recording?.id;
    onRemoved();
    if (previous && sharedWith === 0) await deleteRecording(previous);
  }

  const busy = state.phase === "asking" || state.phase === "recording" || state.phase === "uploading";
  const showStage = ["ready", "recording"].includes(state.phase);
  const face = showStage && stream && state.camera ? <SelfView stream={stream} /> : null;

  return (
    <div className="record-panel">
      {recording && state.phase === "idle" ? (
        <div className="record-panel__existing" data-testid="existing-recording">
          <p>
            Recorded {formatClock(recording.duration_ms ?? 0)}
            {recording.kind === "video" ? " with your camera" : recording.kind === "ai" ? " (AI narration)" : ", audio only"}.
          </p>
          {sharedWith > 0 ? (
            <p className="acct-note" role="status" data-testid="shared-note">
              {sharedWith === 1 ? "One other scene plays" : `${sharedWith} other scenes play`} parts of this recording (from a split). Recording again or deleting it here changes only this scene.
            </p>
          ) : null}
          {saved.status === "loading" ? <p role="status">Loading the recording...</p> : null}
          {saved.status === "error" ? <p role="alert">{saved.message}</p> : null}
          {saved.status === "ready" ? <RecordingPlayer url={saved.url} kind={saved.kind} layout={layout} diagram={diagram?.content} durationMs={recording.duration_ms} highlight={highlight} onTime={onTime} annotations={savedAnnotations} /> : null}
          {recording.kind === "video" ? <LayoutControls layout={layout} onChange={onLayout} onApplyToTour={onApplyLayoutToTour} /> : null}
          <div className="scene-row__actions">
            {confirmingDelete ? (
              <span role="group" aria-label="Confirm deleting the recording">
                <button type="button" className="auth-button auth-button--ghost" onClick={remove}>
                  Delete the recording
                </button>
                <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirmingDelete(false)}>
                  Keep it
                </button>
              </span>
            ) : (
              <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirmingDelete(true)}>
                Delete this recording
              </button>
            )}
          </div>
        </div>
      ) : null}

      {state.phase === "idle" || state.phase === "error" ? (
        <div className="record-panel__start">
          <fieldset className="record-panel__mode">
            <legend>{recording ? "Record this scene again" : "How do you want to record?"}</legend>
            <label>
              <input type="radio" name="record-mode" checked={!wantCamera} onChange={() => setWantCamera(false)} /> Audio only
            </label>
            <label>
              <input type="radio" name="record-mode" checked={wantCamera} onChange={() => setWantCamera(true)} /> Audio and camera
            </label>
          </fieldset>
          {wantCamera && recording?.kind !== "video" ? <LayoutControls layout={layout} onChange={onLayout} onApplyToTour={onApplyLayoutToTour} /> : null}
          {state.phase === "error" ? (
            <p className="auth-message auth-message--error" role="alert">
              {state.message}
            </p>
          ) : null}
          <button type="button" className="auth-button auth-button--primary" onClick={() => recorder.open({ camera: wantCamera })}>
            {state.phase === "error" ? "Try again" : wantCamera ? "Turn on microphone and camera" : "Turn on microphone"}
          </button>
          {recording ? <p className="acct-note">Your current recording stays until the new one is saved.</p> : null}
          {annotationNote ? <p className="auth-message auth-message--error" role="alert">{annotationNote}</p> : null}
        </div>
      ) : null}

      {state.phase === "asking" ? (
        <p role="status">Waiting for your browser's permission prompt. Choose Allow to continue.</p>
      ) : null}

      {showStage ? (
        <div className="record-panel__live">
          {state.cameraProblem ? (
            <p className="auth-message auth-message--error" role="alert">
              {state.cameraProblem} Recording audio only.
            </p>
          ) : null}
          <fieldset className="pointing">
            <legend>Pointing</legend>
            <label className="pointing__check">
              <input type="checkbox" checked={pointing} disabled={state.phase === "recording"} onChange={(event) => setPointing(event.target.checked)} /> Show viewers my mouse pointer, clicks and drawing
            </label>
            {pointing ? (
              <div className="pointing__tools">
                <label>
                  <input type="radio" name="pointer-tool" checked={tool === "pointer"} onChange={() => setTool("pointer")} /> Pointer
                </label>
                <label>
                  <input type="radio" name="pointer-tool" checked={tool === "pen"} onChange={() => setTool("pen")} /> Pen
                </label>
                <div className="auth-field">
                  <label htmlFor="pen-color">Pen colour</label>
                  <select id="pen-color" value={color} onChange={(event) => setColor(event.target.value)}>
                    {PEN_COLORS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}
            <p className="acct-note">{pointing ? (tool === "pen" ? "While recording, drag over the diagram to draw. Drawings fade after a few seconds." : "While recording, move the mouse over the diagram to point, and click to show a ripple. Switch to Pen to draw.") : "Viewers will see only the diagram."}</p>
          </fieldset>
          <PresenterFrame layout={layout} face={face}>
            <DiagramPreview diagram={diagram?.content} />
            {pointing ? <AnnotationCapture recorder={annotations.current} getElapsedMs={recorder.getElapsedMs} recording={state.phase === "recording"} tool={tool} color={color} /> : null}
          </PresenterFrame>
          <div className="record-panel__meter" aria-hidden="true">
            <span style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
          <p className="record-panel__clock" role="timer" aria-live="off" data-testid="clock">
            {state.phase === "recording" ? "Recording " : "Ready. "}
            {formatClock(state.elapsedMs)} of {formatClock(MAX_RECORD_MS)}
          </p>
          <p className="visually-hidden" role="status">
            {state.phase === "recording" ? "Recording started." : "Microphone is on. Press Start recording when you are ready."}
          </p>
          <div className="scene-row__actions">
            {state.phase === "ready" ? (
              <>
                <button type="button" className="auth-button auth-button--primary" onClick={() => { annotations.current = createAnnotationRecorder(); recorder.record(); }}>
                  Start recording
                </button>
                <button type="button" className="auth-button auth-button--ghost" onClick={recorder.close}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className="auth-button auth-button--primary" onClick={recorder.stop}>
                Stop recording
              </button>
            )}
          </div>
        </div>
      ) : null}

      {(state.phase === "review" || state.phase === "uploading") && take ? (
        <div className="record-panel__review">
          <p>
            Your take is {formatClock(take.durationMs)} long. Play it, then save it or record again.
          </p>
          <RecordingPlayer url={take.url} kind={take.kind} layout={layout} diagram={diagram?.content} durationMs={take.durationMs} label="your take" annotations={pointing ? takeAnnotations : []} />
          {state.message ? (
            <p className="auth-message auth-message--error" role="alert">
              {state.message}
            </p>
          ) : null}
          <div className="scene-row__actions">
            <button type="button" className="auth-button auth-button--primary" onClick={save} disabled={state.phase === "uploading"} aria-busy={state.phase === "uploading"}>
              {state.phase === "uploading" ? "Saving..." : state.message ? "Try saving again" : "Save this recording"}
            </button>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => recorder.discard(true)} disabled={busy}>
              Record again
            </button>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => recorder.discard(false)} disabled={busy}>
              Throw it away
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
