import { useEffect, useRef, useState } from "react";
import { freshMemory, hintFor, isOn, shouldShow } from "../../lib/moodHelp.js";
import { recordHint } from "../../lib/stuck.js";

// Mood recognition (Libraries.dev, beta). Its kit and model are under a licence that keeps them out of a public repository, so they are
// found only if the folder is there: with no folder these two lists are empty, nothing is bundled, and the studio works as it does
// without them. Even with the folder, nothing runs until the person turns it on in Settings, and it keeps nothing between visits
// (`baselineKey={null}`) and sends nothing anywhere. It reads positions and timings, never text.
const kits = import.meta.glob("../../mood-recognition/index.ts");
const models = import.meta.glob("../../mood-recognition/MoodRecognition.json");
export const moodAvailable = Object.keys(kits).length > 0 && Object.keys(models).length > 0;

function Chip({ kit, context, actions }) {
  const reading = kit.useMood();
  const memory = useRef(freshMemory());
  const [hint, setHint] = useState(null);
  useEffect(() => {
    if (hint || !shouldShow(reading, memory.current, Date.now())) return;
    const next = hintFor(reading.mood, context);
    if (!next) return;
    memory.current = { ...memory.current, shown: memory.current.shown + 1, lastShownAt: Date.now() };
    setHint(next);
    recordHint(next.id);
  }, [reading.mood, reading.reaction]);
  // A hint that is not used goes away by itself after half a minute.
  useEffect(() => {
    if (!hint) return undefined;
    const timer = setTimeout(() => setHint(null), 30000);
    return () => clearTimeout(timer);
  }, [hint]);
  if (!hint) return null;
  const close = (dismissed) => {
    if (dismissed) memory.current = { ...memory.current, dismissedAt: Date.now() };
    setHint(null);
  };
  return (
    <aside className="mood-chip" role="region" aria-label="Help" aria-live="polite" data-mood-ignore="" data-testid="mood-chip" data-hint={hint.id}>
      <strong>{hint.title}</strong>
      <p>{hint.text}</p>
      <div className="mood-chip__actions">
        {hint.actions.map((action) => (
          <button key={action.id} type="button" className="studio-btn studio-btn--small" onClick={() => { actions[action.id]?.(); close(false); }}>
            {action.label}
          </button>
        ))}
        <button type="button" className="studio-btn studio-btn--small" onClick={() => close(true)}>
          Not now
        </button>
      </div>
      <small>Offered because of how the pointer moved. This is read on your device and not kept.</small>
    </aside>
  );
}

/** Mounts the reader and the hint when the person has turned them on and the kit is present. Otherwise renders nothing. */
export default function MoodGate({ context, actions }) {
  const [loaded, setLoaded] = useState(null);
  const on = moodAvailable && isOn(window.localStorage);
  useEffect(() => {
    if (!on) return undefined;
    let stale = false;
    Promise.all([Object.values(kits)[0](), Object.values(models)[0]()]).then(([kit, model]) => {
      if (!stale) setLoaded({ kit, model: model.default });
    });
    return () => {
      stale = true;
    };
  }, [on]);
  if (!loaded) return null;
  const { MoodProvider } = loaded.kit;
  return (
    <MoodProvider model={loaded.model} baselineKey={null}>
      <Chip kit={loaded.kit} context={context} actions={actions} />
    </MoodProvider>
  );
}