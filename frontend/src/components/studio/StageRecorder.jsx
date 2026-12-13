import { useEffect, useMemo, useRef, useState } from "react";
import useRecorder from "../../hooks/useRecorder.js";
import { apiFetch } from "../../lib/api.js";
import { PEN_COLORS, createAnnotationRecorder, sanitizeAnnotations } from "../../lib/annotations.js";
import { backend } from "../../lib/backend.js";
import { MAX_RECORD_MS, formatClock } from "../../lib/recorder.js";
import CameraControls from "./CameraControls.jsx";
import { deleteRecording, saveRecording } from "../../lib/recordings.js";
import AnnotationCapture from "../tours/AnnotationCapture.jsx";
import DiagramPreview from "../tours/DiagramPreview.jsx";
import PresenterFrame from "../tours/PresenterFrame.jsx";
import RecordingPlayer from "../tours/RecordingPlayer.jsx";
import Orb from "../ui/Orb.jsx";
import { Ring, VoiceGlow } from "../fx/fx.jsx";

const SETTINGS_KEY = "codetrail.studio.recorder";
const loadSettings = () => {
  try {
    return { camera: false, clean: true, polish: false, blur: false, studio: "none", pointing: true, script: true, ...JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "{}") };
  } catch {
    return { camera: false, clean: true, polish: false, blur: false, studio: "none", pointing: true, script: true };
  }
};

function SelfView({ stream }) {
  const element = useRef(null);
  useEffect(() => {
    if (element.current) element.current.srcObject = stream;
  }, [stream]);
  return <video ref={element} autoPlay muted playsInline aria-label="Your camera, as viewers will see it" />;
}

function Toggle({ label, hint, checked, onChange, disabled }) {
  return (
    <label className="rec-toggle" title={hint}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} disabled={disabled} />
      <span>{label}</span>
    </label>
  );
}

/**
 * Recording a scene on the stage itself. The middle is the live preview (the diagram, your camera, your pointer), the
 * narration track of the timeline draws your voice as you speak, and when you stop you save the take or throw it away.
 * Nothing is replaced until a take is saved, so a failed upload never loses the recording the scene already had.
 *
 * `onSaved(recording)` puts the recording on the scene. `onLive({ active, elapsedMs, samples })` lets the timeline draw the voice.
 */
export default function StageRecorder({ tourId, scene, diagram, layout, sharedWith = 0, onSaved, onClose, onLive, onLayout, onFace, onNotes }) {
  const recorder = useRecorder();
  const { state, stream, take, level } = recorder;
  const [settings, setSettings] = useState(loadSettings);
  const [tool, setTool] = useState("pointer");
  const [color, setColor] = useState(PEN_COLORS[0].value);
  const [note, setNote] = useState("");
  const annotations = useRef(createAnnotationRecorder());
  const samples = useRef([]);
  // The glow and the ring read the voice level every frame, so they are given a function that reads the latest one.
  const levelNow = useRef(0);
  levelNow.current = level;
  const readLevel = useRef(() => levelNow.current).current;
  const takeAnnotations = useMemo(() => (take ? sanitizeAnnotations(annotations.current.finish()) : []), [take]);
  const change = (patch) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // The choices are just not remembered.
    }
    return next;
  };

  // Open the devices when the recorder opens, and again when the camera or the voice options change before a take.
  useEffect(() => {
    if (state.phase === "recording" || state.phase === "review" || state.phase === "uploading") return;
    recorder.open({ camera: settings.camera, clean: settings.clean, polish: settings.polish, blur: settings.blur && settings.camera, studio: settings.camera ? settings.studio : "none" });
  }, [settings.camera, settings.clean, settings.polish, settings.blur, settings.studio]);

  // The voice, as a row of bars, for the timeline's narration track.
  useEffect(() => {
    if (state.phase !== "recording") return;
    samples.current.push(Math.round(level * 100) / 100);
    onLive?.({ active: true, elapsedMs: state.elapsedMs, samples: samples.current });
  }, [state.phase, state.elapsedMs]);
  useEffect(() => {
    if (state.phase === "ready") samples.current = [];
    if (state.phase !== "recording") onLive?.(null);
  }, [state.phase]);
  useEffect(() => () => onLive?.(null), []);

  function start() {
    samples.current = [];
    annotations.current = createAnnotationRecorder();
    setNote("");
    recorder.record();
  }
  function close() {
    recorder.close();
    onClose();
  }
  function again() {
    recorder.discard(false);
    recorder.open({ camera: settings.camera, clean: settings.clean, polish: settings.polish, blur: settings.blur && settings.camera, studio: settings.camera ? settings.studio : "none" });
  }
  function throwAway() {
    recorder.discard(false);
    onClose();
  }
  async function save() {
    if (!take) return;
    recorder.setPhase({ type: "upload" });
    const result = await saveRecording({ tourId, sceneKey: scene.key, blob: take.blob, kind: take.kind, mime: take.mime, durationMs: take.durationMs });
    if (!result.ok) {
      recorder.setPhase({ type: "upload-failed", message: result.message });
      return;
    }
    // The pointer and pen go with the take. If they cannot be saved the recording still stands.
    const data = settings.pointing ? annotations.current.finish() : null;
    let annotationNote = "";
    if (data) {
      const stored = await backend.from("recording_annotations").insert({ recording_id: result.recording.id, data });
      if (stored.error) annotationNote = "The recording was saved, but your pointer and drawing couldn't be. They won't show to viewers.";
    }
    // The words are written a little after saving.
    apiFetch("/api/jobs", { method: "POST", body: { type: "transcribe_scene", recordingId: result.recording.id } });
    const previous = scene.recording?.id;
    onSaved(result.recording, annotationNote);
    if (previous && sharedWith === 0) deleteRecording(previous);
    recorder.close();
    onClose();
  }

  const busy = state.phase === "asking" || state.phase === "uploading";
  const live = ["ready", "recording"].includes(state.phase);
  const face = live && stream && state.camera ? <SelfView stream={stream} /> : null;
  const reviewing = (state.phase === "review" || state.phase === "uploading") && take;

  return (
    <div className="stage-recorder" data-testid="stage-recorder" role="region" aria-label={`Recording ${scene.title || "this scene"}`}>
      <header className="stage-recorder__head">
        <strong>{state.phase === "recording" ? "Recording" : reviewing ? "Your take" : "Record"}</strong>
        <span className="stage-recorder__scene">{scene.title || "Untitled scene"}</span>
        <button type="button" className="studio-icon-btn" onClick={close} disabled={state.phase === "uploading"} aria-label="Close the recorder" title="Close the recorder">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>

      <div className="stage-recorder__screen">
        {/* The glow is an overlay laid over the screen, not a wrapper around it, so the picture and the camera are never re-created by it. */}
        <div className="stage-recorder__glow" aria-hidden="true">
          <VoiceGlow level={readLevel} active={live}>
            <div className="stage-recorder__glow-host" />
          </VoiceGlow>
        </div>
        <div className="stage-recorder__view">
        {reviewing ? (
          <div className="stage-recorder__review">
            <RecordingPlayer url={take.url} kind={take.kind} layout={layout} diagram={diagram} durationMs={take.durationMs} label="your take" annotations={settings.pointing ? takeAnnotations : []} />
          </div>
        ) : (
          <div className="monitor">
            <div className="monitor__screen">
              <PresenterFrame layout={layout} face={face} onFace={face ? onFace : null}>
                <DiagramPreview diagram={diagram} label={scene.title || "Scene"} />
                {settings.pointing && live ? <AnnotationCapture recorder={annotations.current} getElapsedMs={recorder.getElapsedMs} recording={state.phase === "recording"} tool={tool} color={color} /> : null}
              </PresenterFrame>
            </div>
          </div>
        )}
        </div>
        {settings.script && !reviewing ? (
          <aside className="stage-recorder__script" aria-label="Your script">
            <label htmlFor="rec-script">Script</label>
            <textarea id="rec-script" value={scene.notes ?? ""} maxLength={2000} onChange={(event) => onNotes?.(event.target.value)} placeholder="Write what you will say, or paste it. It stays with the scene, and you can read it while you record." />
            <span className="stage-recorder__script-count">{(scene.notes ?? "").trim() ? `${(scene.notes ?? "").trim().split(/\s+/).length} words, about ${Math.max(1, Math.round((scene.notes ?? "").trim().split(/\s+/).length / 2.5))} seconds` : "Nothing written yet"}</span>
          </aside>
        ) : null}
        {state.phase === "asking" ? <p className="stage-recorder__say" role="status">Waiting for your browser's permission prompt. Choose Allow to continue.</p> : null}
        {state.phase === "error" ? (
          <div className="stage-recorder__say" role="alert">
            <p>{state.message}</p>
            <button type="button" className="studio-btn" onClick={() => recorder.open({ camera: settings.camera, clean: settings.clean, polish: settings.polish })}>
              Try again
            </button>
          </div>
        ) : null}
      </div>

      <div className="stage-recorder__bar">
        {state.cameraProblem ? <p className="stage-recorder__problem" role="alert">{state.cameraProblem} Recording audio only.</p> : null}
        {state.blurProblem ? <p className="stage-recorder__problem" role="alert" data-testid="blur-problem">{state.blurProblem} Recording with your plain camera.</p> : null}
        {reviewing ? (
          <>
            <span className="stage-recorder__clock">Your take is {formatClock(take.durationMs)} long. Play it, then save it or record again.</span>
            {state.message ? <span className="stage-recorder__problem" role="alert">{state.message}</span> : null}
            <span className="stage-recorder__actions">
              <button type="button" className="studio-btn studio-btn--primary" onClick={save} disabled={busy} aria-busy={state.phase === "uploading"}>
                {state.phase === "uploading" ? (
                <>
                  <Orb state="working" size={20} label="Saving" decorative /> Saving...
                </>
              ) : state.message ? "Try saving again" : "Save this recording"}
              </button>
              <button type="button" className="studio-btn" onClick={again} disabled={busy}>
                Record again
              </button>
              <button type="button" className="studio-btn" onClick={throwAway} disabled={busy}>
                Throw it away
              </button>
            </span>
          </>
        ) : (
          <>
            <span className="stage-recorder__options" role="group" aria-label="Recording options">
              <Toggle label="Camera" hint="Show your face next to the diagram" checked={settings.camera} onChange={(camera) => change({ camera })} disabled={state.phase === "recording" || busy} />
              <Toggle label="Clean up my voice" hint="The browser's noise suppression, echo cancellation and level control" checked={settings.clean} onChange={(clean) => change({ clean })} disabled={state.phase === "recording" || busy} />
              <Toggle label="Even out my voice" hint="Cuts low rumble, evens loud and quiet words, lifts the level" checked={settings.polish} onChange={(polish) => change({ polish })} disabled={state.phase === "recording" || busy} />
          <Toggle label="Blur my background" hint="Blurs everything behind you, on this device. The first time it needs a moment to load. The blur is part of the recording, so it can not be removed later." checked={settings.blur && settings.camera && settings.studio === "none"} onChange={(blur) => change({ blur })} disabled={state.phase === "recording" || busy || !settings.camera || settings.studio !== "none"} />
          <label className="rec-toggle rec-select" title="Lights you from behind, using the same on-device person finder as the blur. It is part of the recording, so it can not be removed later. Looks that only tint the picture are in the Camera panel and can be changed at any time.">
            <span>Studio light</span>
            <select value={settings.studio} onChange={(event) => change({ studio: event.target.value })} disabled={state.phase === "recording" || busy || !settings.camera} aria-label="Studio light">
              <option value="none">None</option>
              <option value="rim">Rim light on a dark room</option>
              <option value="silhouette">Golden silhouette</option>
            </select>
          </label>
              <Toggle label="Script" hint="Show the words you plan to say, beside the preview" checked={settings.script} onChange={(script) => change({ script })} />
              <Toggle label="Pointer and pen" hint="Show viewers your mouse pointer, clicks and drawing" checked={settings.pointing} onChange={(pointing) => change({ pointing })} disabled={state.phase === "recording"} />
              {settings.camera ? <CameraControls layout={layout} onChange={(next) => onLayout?.(next)} opens="up" /> : null}
              {settings.pointing ? (
                <span className="rec-tools">
                  <button type="button" aria-pressed={tool === "pointer"} onClick={() => setTool("pointer")}>Pointer</button>
                  <button type="button" aria-pressed={tool === "pen"} onClick={() => setTool("pen")}>Pen</button>
                  <select value={color} onChange={(event) => setColor(event.target.value)} aria-label="Pen colour" disabled={tool !== "pen"}>
                    {PEN_COLORS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </span>
              ) : null}
            </span>
            <Ring level={readLevel} state={state.phase === "recording" ? "listening" : "idle"} size={36} />
            <span className="stage-recorder__meter" aria-hidden="true">
              <span style={{ width: `${Math.round(level * 100)}%` }} />
            </span>
            <span className="stage-recorder__clock" role="timer" aria-live="off" data-testid="clock">
              {state.phase === "recording" ? "Recording " : "Ready. "}
              {formatClock(state.elapsedMs)} of {formatClock(MAX_RECORD_MS)}
            </span>
            <span className="stage-recorder__actions">
              {state.phase === "recording" ? (
                <button type="button" className="studio-btn studio-btn--primary studio-btn--rec" onClick={recorder.stop}>
                  Stop recording
                </button>
              ) : (
                <button type="button" className="studio-btn studio-btn--primary studio-btn--rec" onClick={start} disabled={state.phase !== "ready"}>
                  Start recording
                </button>
              )}
            </span>
          </>
        )}
        <span className="visually-hidden" role="status">
          {state.phase === "recording" ? "Recording started." : state.phase === "ready" ? "Microphone is on. Press Start recording when you are ready." : ""}
        </span>
        {note ? <span className="stage-recorder__problem" role="alert">{note}</span> : null}
      </div>
    </div>
  );
}
