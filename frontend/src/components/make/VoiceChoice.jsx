import { useEffect, useRef, useState } from "react";
import { AI_VOICES, DEFAULT_VOICE, MAX_SCRIPT_CHARS } from "../../../../shared/voices.js";
import { attachVoiceToDraft, makeVoice } from "../../lib/voice.js";
import Orb from "../ui/Orb.jsx";
const CHOICE_KEY = "codetrail.make.voice";
const VOICE_KEY = "codetrail.voice";
/**
 * Who reads the video: the creator, in their own voice (record each scene), or an AI voice that reads each scene's script.
 * With the AI voice the scenes are voiced one after the other, each put on its scene as soon as it is ready, and a scene that
 * fails is named so it can be tried again. A scene that already has a recording of the creator's is never replaced here.
 */
export default function VoiceChoice({ tourId, scenes, onChanged, autoStart = false }) {
  const [choice, setChoice] = useState(() => (autoStart || window.localStorage.getItem(CHOICE_KEY) === "ai" ? "ai" : "own"));
  const started = useRef(false);
  const [voice, setVoice] = useState(() => (AI_VOICES.some((item) => item.id === window.localStorage.getItem(VOICE_KEY)) ? window.localStorage.getItem(VOICE_KEY) : DEFAULT_VOICE));
  const [run, setRun] = useState({ phase: "idle", done: 0, total: 0, current: "", failed: [] });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const todo = scenes.filter((scene) => !scene.recorded && scene.script && scene.script.length <= MAX_SCRIPT_CHARS);
  const noScript = scenes.filter((scene) => !scene.recorded && !scene.script).length;
  const busy = run.phase === "working";
  function pick(next) {
    setChoice(next);
    window.localStorage.setItem(CHOICE_KEY, next);
  }
  async function makeAll() {
    const failed = [];
    setRun({ phase: "working", done: 0, total: todo.length, current: todo[0]?.title ?? "", failed });
    for (const [index, scene] of todo.entries()) {
      if (!alive.current) return;
      setRun({ phase: "working", done: index, total: todo.length, current: scene.title, failed: [...failed] });
      const made = await makeVoice({ tourId, sceneKey: scene.key, voice });
      if (!made.ok) {
        failed.push(`${scene.number}. ${scene.title}: ${made.message}`);
        continue;
      }
      const attached = await attachVoiceToDraft({ tourId, sceneKey: scene.key, result: made.result, voice });
      if (!attached.ok) failed.push(`${scene.number}. ${scene.title}: ${attached.message}`);
      await onChanged?.();
    }
    if (alive.current) setRun({ phase: "finished", done: todo.length, total: todo.length, current: "", failed });
  }
  // Make the whole video for me: the voices start by themselves once, as soon as the scenes are known.
  useEffect(() => {
    if (!autoStart || started.current || scenes.length === 0 || todo.length === 0) return;
    started.current = true;
    setChoice("ai");
    makeAll();
  }, [autoStart, scenes.length, todo.length]);
  return (
    <fieldset className="voice-choice" data-testid="voice-choice">
      <legend>Who reads the video?</legend>
      <label className="voice-choice__option">
        <input type="radio" name="make-voice" checked={choice === "own"} onChange={() => pick("own")} disabled={busy} />
        <span>
          <strong>My own voice</strong>
          <small>Record each scene yourself, with the script in front of you.</small>
        </span>
      </label>
      <label className="voice-choice__option">
        <input type="radio" name="make-voice" checked={choice === "ai"} onChange={() => pick("ai")} disabled={busy} />
        <span>
          <strong>An AI voice</strong>
          <small>Amazon Polly reads each scene's script. The video says the voice is made by AI. You can still record any scene yourself later.</small>
        </span>
      </label>
      {choice === "ai" ? (
        <div className="voice-choice__ai" data-testid="voice-choice-ai">
          <label className="voice-panel__field">
            <span>Voice</span>
            <select value={voice} disabled={busy} onChange={(event) => { setVoice(event.target.value); window.localStorage.setItem(VOICE_KEY, event.target.value); }}>
              {AI_VOICES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="auth-button auth-button--primary" onClick={makeAll} disabled={busy || todo.length === 0} aria-busy={busy}>
            {busy ? (
              <>
                <Orb state="composing" size={20} label="Making the voices" decorative /> Making voice {Math.min(run.done + 1, run.total)} of {run.total}...
              </>
            ) : todo.length === 0 ? "Every scene has a voice" : `Make the voice for ${todo.length === 1 ? "1 scene" : `${todo.length} scenes`}`}
          </button>
          {busy ? <p role="status" className="acct-note">Reading scene: {run.current}</p> : null}
          {noScript > 0 && !busy ? <p className="acct-note">{noScript === 1 ? "1 scene has" : `${noScript} scenes have`} no script, so it stays a silent card. Add a script in the studio to give it a voice.</p> : null}
          {run.phase === "finished" && run.failed.length === 0 ? <p role="status" className="acct-note">Done. Play the preview to hear it.</p> : null}
          {run.failed.length > 0 && !busy ? (
            <div role="alert" className="auth-message auth-message--error">
              <p>{run.failed.length === 1 ? "One scene" : `${run.failed.length} scenes`} could not be voiced:</p>
              <ul>
                {run.failed.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}