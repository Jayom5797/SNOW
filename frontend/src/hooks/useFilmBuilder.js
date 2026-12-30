import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "../lib/backend.js";
import { designScene } from "../lib/design.js";
import { statesOfDraft } from "../lib/describe.js";
import { applyDesign, sceneKeyOf } from "../lib/sceneDesigns.js";

const AT_ONCE = 3; // the server allows three designs at a time
const WAIT_MS = 8000;
const MAX_WAITS = 8;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Writes the scenes of a film made from a written idea, three at a time, and puts each on its scene of the tour as soon as it is done.
 * Each scene is "waiting", "writing", "ready" or "failed" with a message. What is done is read from the saved draft, so after a reload only the
 * scenes that still have no designed version are written, and a scene that failed can be tried again on its own.
 * @param {{tourId: string, count: number}} options
 */
export default function useFilmBuilder({ tourId, count }) {
  const [states, setStates] = useState(() => Array.from({ length: count }, () => ({ status: "waiting", message: "", percent: 0 })));
  const [loaded, setLoaded] = useState(false);
  const alive = useRef(true);
  const started = useRef(false);
  const saving = useRef(Promise.resolve());
  const failedNow = useRef([]);
  const set = useCallback(
    (index, patch) => {
      if (patch.status === "failed") failedNow.current = [...new Set([...failedNow.current, index])];
      else if (patch.status === "ready" || patch.status === "writing") failedNow.current = failedNow.current.filter((item) => item !== index);
      return alive.current && setStates((now) => now.map((state, i) => (i === index ? { ...state, ...patch } : state)));
    },
    [],
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const writeOne = useCallback(
    async (index) => {
      const sceneKey = sceneKeyOf(index);
      set(index, { status: "writing", message: "Starting", percent: 0 });
      for (let wait = 0; wait <= MAX_WAITS; wait += 1) {
        const result = await designScene({ tourId, sceneKey, onProgress: (percent, message) => set(index, { status: "writing", message, percent }) });
        if (!alive.current) return false;
        if (!result.ok) {
          // Three scenes are already being written (for example after a reload): wait a moment and ask again.
          if (/already being designed|wait for it/i.test(result.message) && wait < MAX_WAITS) {
            set(index, { status: "writing", message: "Waiting for a free place", percent: 0 });
            await sleep(WAIT_MS);
            continue;
          }
          set(index, { status: "failed", message: result.message, percent: 0 });
          return !/daily limit/i.test(result.message);
        }
        // Saving one result after another keeps two scenes that finish together from clashing on the draft's revision.
        const applied = await (saving.current = saving.current.then(() => applyDesign({ tourId, sceneKey, composition: result.result.composition }, { backend })));
        if (!alive.current) return false;
        set(index, applied.ok ? { status: "ready", message: "", percent: 100 } : { status: "failed", message: applied.message, percent: 0 });
        return true;
      }
      return true;
    },
    [set, tourId],
  );

  const run = useCallback(
    async (indexes) => {
      const queue = [...indexes];
      let stop = false;
      const worker = async () => {
        while (queue.length && alive.current && !stop) {
          const index = queue.shift();
          const keepGoing = await writeOne(index);
          if (!keepGoing) stop = true;
        }
      };
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
    },
    [writeOne],
  );

  // On arrival: read the draft, mark what is done, and write the rest.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const draft = await backend.from("tour_drafts").select("content").eq("tour_id", tourId).maybeSingle();
      if (!alive.current) return;
      const done = draft.data ? statesOfDraft(draft.data.content, count) : Array.from({ length: count }, () => "waiting");
      setStates(done.map((status) => ({ status, message: "", percent: status === "ready" ? 100 : 0 })));
      setLoaded(true);
      await run(done.flatMap((status, index) => (status === "waiting" ? [index] : [])));
      // A scene that did not pass its checks gets up to two more goes by itself: the writer starts again from nothing and often gets it right.
      for (let round = 0; round < 2 && alive.current && failedNow.current.length > 0; round += 1) await run([...failedNow.current]);
    })();
  }, [count, run, tourId]);

  const retry = useCallback((index) => run([index]), [run]);
  const ready = states.filter((state) => state.status === "ready").length;
  const failed = states.filter((state) => state.status === "failed").length;
  const finished = loaded && states.every((state) => state.status === "ready" || state.status === "failed");
  return { states, ready, failed, finished, loaded, retry };
}
