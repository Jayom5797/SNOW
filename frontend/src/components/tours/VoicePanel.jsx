import { useEffect, useRef, useState } from "react";
import { AI_VOICES, DEFAULT_VOICE, MAX_SCRIPT_CHARS } from "../../../../shared/voices.js";
import { makeVoice, withMadeVoice } from "../../lib/voice.js";
import Orb from "../ui/Orb.jsx";
const KEY = "codetrail.voice";
const rememberedVoice = () => {
  const saved = window.localStorage.getItem(KEY);
  return AI_VOICES.some((item) => item.id === saved) ? saved : DEFAULT_VOICE;
};
/**
 * The voice of the selected scene: the words it says (the script, editable here) and a made voice that reads them.
 * A made voice replaces the recording of the scene, is labelled as AI wherever the scene is played, and gives way
 * the moment the creator records their own voice. The recording and the made voice are the same thing to the rest of the tour.
 */
export default function VoicePanel({ tourId, scene, onScene, disabled = false }) {
  const [voice, setVoice] = useState(rememberedVoice);
  const [state, setState] = useState({ phase: "idle", progress: 0, message: "" });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const script = scene.notes ?? "";
  const tooLong = script.length > MAX_SCRIPT_CHARS;
  const busy = state.phase === "working";
  async function make() {
    setState({ phase: "working", progress: 0, message: "Starting" });
    const sceneKey = scene.key;
    const answer = await makeVoice({ tourId, sceneKey, voice, script, onProgress: (progress, message) => alive.current && setState({ phase: "working", progress, message }) });
    if (!alive.current) return;
    if (!answer.ok) return setState({ phase: "failed", progress: 0, message: answer.message });
    onScene((current) => (current.key === sceneKey ? withMadeVoice(current, answer.result, voice) : current), `voice:${sceneKey}`);
    return setState({ phase: "done", progress: 100, message: "The voice is on this scene. Press play on the timeline to hear it." });
  }
  return (
    <section className="voice-panel" aria-label="Voice" data-testid="voice-panel">
      <strong>Voice</strong>
      <label className="voice-panel__field">
        <span>Script, what the voice says</span>
        <textarea rows={4} value={script} maxLength={MAX_SCRIPT_CHARS + 400} disabled={disabled || busy} placeholder="Write what should be said over this scene." onChange={(event) => onScene((current) => ({ ...current, notes: event.target.value }), `notes:${scene.key}`)} />
      </label>
      <p className="acct-note" data-count={tooLong ? "over" : "ok"}>
        {script.length} of {MAX_SCRIPT_CHARS} characters
      </p>
      <label className="voice-panel__field">
        <span>Made voice</span>
        <select value={voice} disabled={disabled || busy} onChange={(event) => { setVoice(event.target.value); window.localStorage.setItem(KEY, event.target.value); }}>
          {AI_VOICES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="auth-button auth-button--primary" onClick={make} disabled={disabled || busy || !script.trim() || tooLong} aria-busy={busy}>
        {busy ? (
          <>
            <Orb state="composing" size={20} label="Making the voice" decorative /> Making the voice...
          </>
        ) : scene.voice ? "Make the voice again" : "Make the voice"}
      </button>
      {busy ? <progress max="100" value={state.progress} aria-label="Voice progress" /> : null}
      {state.phase === "failed" ? <p className="auth-message auth-message--error" role="alert">{state.message}</p> : null}
      {state.phase === "done" ? <p className="acct-note" role="status">{state.message}</p> : null}
      <p className="acct-note" data-testid="voice-source">
        {scene.voice ? `This scene is read by an AI voice (${scene.voice.name}). Viewers are told. Record the scene to use your own voice instead.` : scene.recording ? "This scene has your own recording. Making a voice replaces it." : "Or record this scene yourself. A made voice is always labelled as AI."}
      </p>
    </section>
  );
}
