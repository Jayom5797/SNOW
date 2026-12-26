import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "../lib/backend.js";
import { attachVoiceToDraft, makeVoice } from "../lib/voice.js";
import { sceneKeyOf } from "../lib/sceneDesigns.js";
import { AI_VOICES, DEFAULT_VOICE } from "../../../shared/voices.js";

const VOICE_KEY = "snow.voice";
const AT_ONCE = 2; // the server allows two voices at a time
const storedVoice = () => {
  try {
    const value = window.localStorage.getItem(VOICE_KEY);
    return AI_VOICES.some((item) => item.id === value) ? value : DEFAULT_VOICE;
  } catch {
    return DEFAULT_VOICE;
  }
};

/**
 * Which built scenes still need a voice: they are in the tour, have something to say (the script of the scene) and no recording yet.
 * @param {object} content the saved tour draft
 * @param {Array<{status: string}>} states one per outline scene, from the scene builder
 * @returns {number[]} outline indexes
 */
export function voicelessIndexes(content, states) {
  const byKey = new Map((content?.scenes ?? []).map((scene) => [scene.key, scene]));
  const list = [];
  states.forEach((state, index) => {
    if (state.status !== "ready") return;
    const scene = byKey.get(sceneKeyOf(index));
    if (scene && !scene.recording && typeof scene.notes === "string" && scene.notes.trim()) list.push(index);
  });
  return list;
}

/**
 * Makes an AI voice for every built scene that has a script and no recording, two at a time, and puts each on its scene as it is ready.
 * Each scene is "idle", "working", "done" or "failed" with a message. What needs a voice is read from the saved draft, so it is right
 * after a reload and a scene that already has a recording or a voice is never touched.
 */
export default function useSceneVoices({ tourId, states }) {
  const [voice, setVoiceState] = useState(storedVoice);
  const [needing, setNeeding] = useState([]);
  const [progress, setProgress] = useState({});
  const [running, setRunning] = useState(false);
  const alive = useRef(true);
  // Two voices finish at nearly the same time. Saving them on the draft one after the other keeps either from losing a revision clash.
  const saving = useRef(Promise.resolve());
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const readyCount = states.filter((state) => state.status === "ready").length;
  const refresh = useCallback(async () => {
    const draft = await backend.from("tour_drafts").select("content").eq("tour_id", tourId).maybeSingle();
    if (draft.data && alive.current) setNeeding(voicelessIndexes(draft.data.content, states));
  }, [tourId, states]);
  useEffect(() => {
    refresh();
  }, [readyCount, tourId]); // eslint-disable-line react-hooks/exhaustive-deps
  const setVoice = (next) => {
    setVoiceState(next);
    try {
      window.localStorage.setItem(VOICE_KEY, next);
    } catch {
      // Not remembered, still used for this visit.
    }
  };
  const one = useCallback(
    async (index, chosen) => {
      const sceneKey = sceneKeyOf(index);
      setProgress((now) => ({ ...now, [index]: { status: "working", message: "" } }));
      const made = await makeVoice({ tourId, sceneKey, voice: chosen });
      if (!alive.current) return false;
      if (!made.ok) {
        setProgress((now) => ({ ...now, [index]: { status: "failed", message: made.message } }));
        return /daily limit/i.test(made.message) ? "stop" : false;
      }
      const turn = saving.current.then(() => attachVoiceToDraft({ tourId, sceneKey, result: made.result, voice: chosen }));
      saving.current = turn.catch(() => {});
      const attached = await turn;
      if (!alive.current) return false;
      setProgress((now) => ({ ...now, [index]: attached.ok ? { status: "done", message: "" } : { status: "failed", message: attached.message } }));
      if (attached.ok) setNeeding((now) => now.filter((item) => item !== index));
      return attached.ok;
    },
    [tourId],
  );
  const run = useCallback(
    async (indexes) => {
      if (running || indexes.length === 0) return;
      setRunning(true);
      const queue = [...indexes];
      let stopped = false;
      const worker = async () => {
        while (queue.length > 0 && !stopped && alive.current) {
          const index = queue.shift();
          if ((await one(index, voice)) === "stop") stopped = true;
        }
      };
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
      if (alive.current) setRunning(false);
    },
    [running, one, voice],
  );
  const start = useCallback(() => run(needing), [run, needing]);
  const retry = useCallback((index) => run([index]), [run]);
  const stateOf = (index) => progress[index] ?? { status: "idle", message: "" };
  return { voice, setVoice, needing, running, start, retry, stateOf, voices: AI_VOICES };
}
