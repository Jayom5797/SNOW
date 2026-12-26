import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";
import { summarize } from "../lib/outline.js";
import { startSceneBuild, readBuilds } from "../lib/sceneBuildRunner.js";
import { BUILD_AT_ONCE, applyBuiltScene, classifyRun, nextToStart, shouldRetryOnce } from "../lib/sceneBuilds.js";

const POLL_MS = 2500;
const STORE = "snow.create.";

/** What the page remembers between visits, per outline run: which scene runs were started, and which scenes are already in the tour. */
const read = (key) => {
  try {
    const value = JSON.parse(window.localStorage.getItem(`${STORE}${key}`) ?? "null");
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    window.localStorage.setItem(`${STORE}${key}`, JSON.stringify(value));
  } catch {
    // Not remembered: the builds still run, they just cannot be picked up after a reload.
  }
};
export const rememberCreate = write;
export const recallCreate = read;

/**
 * Builds the scenes of a confirmed outline, a few at a time, and puts each into the tour as it finishes.
 * @param {{key: string, tourId: string, outline: object, brief: string, repositoryId: string}} o
 * Each scene is "waiting", "building", "ready" (in the tour) or "failed", with a message.
 */
export default function useSceneBuilder({ key, tourId, outline, brief, repositoryId }) {
  const count = outline.scenes.length;
  const [state, setState] = useState(() => {
    const saved = read(key);
    return { jobs: saved?.jobs ?? {}, done: saved?.done ?? {}, failed: saved?.failed ?? {}, notes: saved?.notes ?? {}, retried: saved?.retried ?? {} };
  });
  const [live, setLive] = useState({}); // index -> { status, message } from the runs
  const placing = useRef(new Set());
  const starting = useRef(new Set());
  const stopped = useRef(false);
  const latest = useRef(state);
  latest.current = state;
  const update = useCallback(
    (change) =>
      setState((current) => {
        const next = change(current);
        write(key, { ...(read(key) ?? {}), ...next });
        return next;
      }),
    [key],
  );

  // One reading of every scene that has a run and is not finished yet.
  useEffect(() => {
    stopped.current = false;
    let timer = null;
    const tick = async () => {
      const current = latest.current;
      const open = Object.entries(current.jobs).filter(([index]) => !current.done[index] && !current.failed[index]);
      if (open.length > 0) {
        const reading = await readBuilds(backend, open.map(([, id]) => id));
        if (stopped.current) return;
        if (reading) {
          const next = {};
          for (const [index, id] of open) {
            const entry = reading.get(id);
            next[index] = entry ? { ...classifyRun(entry), run: entry.run } : { status: "building" };
          }
          setLive((previous) => ({ ...previous, ...next }));
          // A finished scene goes into the tour, one at a time per scene.
          for (const [index, item] of Object.entries(next)) {
            if (item.status === "ready" && !placing.current.has(index)) {
              placing.current.add(index);
              applyBuiltScene({ tourId, index: Number(index), built: item.scene, outline, run: { repository_id: item.run?.repository_id ?? repositoryId, snapshot_id: item.run?.snapshot_id } }, { backend, apiFetch }).then((result) => {
                placing.current.delete(index);
                if (stopped.current) return;
                update((now) => (result.ok ? { ...now, done: { ...now.done, [index]: true }, notes: result.warning ? { ...now.notes, [index]: result.warning } : now.notes } : { ...now, failed: { ...now.failed, [index]: result.message } }));
              });
            } else if (item.status === "failed") {
              if (shouldRetryOnce(latest.current.retried, index) && !latest.current.failed[index]) {
                // The first failure: start a new run for this scene by itself.
                update((now) => {
                  if (!shouldRetryOnce(now.retried, index)) return now;
                  const { [index]: _job, ...jobs } = now.jobs;
                  return { ...now, jobs, retried: { ...(now.retried ?? {}), [index]: true } };
                });
                setLive((previous) => {
                  const { [index]: _gone, ...rest } = previous;
                  return rest;
                });
              } else {
                update((now) => (now.failed[index] ? now : { ...now, failed: { ...now.failed, [index]: item.message } }));
              }
            }
          }
        }
      }
      if (!stopped.current) timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      stopped.current = true;
      clearTimeout(timer);
    };
  }, [tourId, outline, repositoryId, update]);

  const states = useMemo(
    () =>
      outline.scenes.map((_, index) => {
        const id = String(index);
        if (state.done[id]) return { status: "ready", ...(state.notes[id] ? { note: state.notes[id] } : {}) };
        if (state.failed[id]) return { status: "failed", message: state.failed[id] };
        if (state.jobs[id]) return { status: "building", placing: live[id]?.status === "ready" };
        return { status: "waiting" };
      }),
    [outline, state, live],
  );

  // Start waiting scenes whenever there is room.
  useEffect(() => {
    const start = nextToStart(states, BUILD_AT_ONCE).filter((index) => !starting.current.has(index));
    for (const index of start) {
      starting.current.add(index);
      startSceneBuild(apiFetch, { repositoryId, brief, outline, index }).then((result) => {
        starting.current.delete(index);
        if (stopped.current) return;
        if (result.ok) update((now) => ({ ...now, jobs: { ...now.jobs, [index]: result.id }, failed: Object.fromEntries(Object.entries(now.failed).filter(([i]) => Number(i) !== index)) }));
        else if (!result.retry) update((now) => ({ ...now, failed: { ...now.failed, [index]: result.message } }));
        // A limit that will pass: the scene stays waiting and is tried again when another finishes.
      });
    }
  }, [states, repositoryId, brief, outline, update]);

  // Build one scene again: a new run for just that scene, nothing else touched.
  const retry = useCallback(
    (index) => {
      const id = String(index);
      update((now) => {
        const { [id]: _job, ...jobs } = now.jobs;
        const { [id]: _failure, ...failed } = now.failed;
        return { ...now, jobs, failed };
      });
      setLive((previous) => {
        const { [id]: _gone, ...rest } = previous;
        return rest;
      });
    },
    [update],
  );

  return { states, summary: summarize(states), retry, count };
}
