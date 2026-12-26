import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { backend } from "../lib/backend.js";
import { designScene } from "../lib/design.js";
import { applyDesign, designableIndexes, designedKeysOf, sceneKeyOf } from "../lib/sceneDesigns.js";

/**
 * Designs the figure scenes of a built video, one after another, when the creator asks. Each scene is "idle", "designing", "done" or
 * "failed" with a message. Which scenes already have a designed version is read from the saved draft, so it is right after a reload.
 * @param {{tourId: string, outline: {scenes: object[]}, states: Array<{status: string}>}} o
 */
export default function useSceneDesigner({ tourId, outline, states }) {
  const [designed, setDesigned] = useState(() => new Set());
  const [progress, setProgress] = useState({}); // index -> { status, message, percent }
  const [running, setRunning] = useState(false);
  const alive = useRef(true);
  const latest = useRef({ states, designed });
  latest.current = { states, designed };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const readDraft = useCallback(async () => {
    const draft = await backend.from("tour_drafts").select("content").eq("tour_id", tourId).maybeSingle();
    if (draft.data && alive.current) setDesigned(designedKeysOf(draft.data.content));
  }, [tourId]);
  // Read once on arrival, and again whenever the number of built scenes changes (a rebuilt scene loses its designed version).
  const readyCount = states.filter((state) => state.status === "ready").length;
  useEffect(() => {
    readDraft();
  }, [readDraft, readyCount]);
  const eligible = useMemo(() => designableIndexes(outline, states, designed), [outline, states, designed]);
  const run = useCallback(
    async (indexes) => {
      if (running) return;
      setRunning(true);
      for (const index of indexes) {
        if (!alive.current) break;
        const sceneKey = sceneKeyOf(index);
        setProgress((now) => ({ ...now, [index]: { status: "designing", message: "Starting", percent: 0 } }));
        const result = await designScene({
          tourId,
          sceneKey,
          onProgress: (percent, message) => alive.current && setProgress((now) => ({ ...now, [index]: { status: "designing", message, percent } })),
        });
        if (!alive.current) break;
        if (!result.ok) {
          setProgress((now) => ({ ...now, [index]: { status: "failed", message: result.message } }));
          // A daily or concurrent limit will not pass by trying the next scene.
          if (/daily limit|already designing|at most/i.test(result.message)) break;
          continue;
        }
        const applied = await applyDesign({ tourId, sceneKey, composition: result.result.composition }, { backend });
        if (!alive.current) break;
        setProgress((now) => ({ ...now, [index]: applied.ok ? { status: "done", message: "" } : { status: "failed", message: applied.message } }));
        if (applied.ok) setDesigned((now) => new Set([...now, sceneKey]));
      }
      if (alive.current) setRunning(false);
    },
    [running, tourId],
  );
  const start = useCallback(() => run(designableIndexes(outline, latest.current.states, latest.current.designed)), [run, outline]);
  const retry = useCallback((index) => run([index]), [run]);
  const stateOf = (index) => {
    const live = progress[index];
    if (live) return live;
    return designed.has(sceneKeyOf(index)) ? { status: "done", message: "" } : { status: "idle", message: "" };
  };
  return { eligible, designed, running, start, retry, stateOf };
}
