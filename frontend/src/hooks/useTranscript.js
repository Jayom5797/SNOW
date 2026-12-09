import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api.js";
import { backend } from "../lib/backend.js";

const POLL_MS = 1500;
const GIVE_UP_MS = 5 * 60 * 1000;

// The transcript of one recording, and the job that writes it.
//
// phase: "loading", "none" (no transcript yet), "starting", "working", "failed", "ready", "error"
// `start()` asks the worker to write the transcript (again). `saveSegments()` stores corrected
// wording; the database refuses any change to the timing.
export default function useTranscript(recordingId) {
  const [state, setState] = useState({ phase: "loading", transcript: null, progress: 0, message: "", error: "" });
  const alive = useRef(true);
  const run = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!recordingId) {
      setState({ phase: "none", transcript: null, progress: 0, message: "", error: "" });
      return;
    }
    run.current += 1;
    setState((current) => ({ ...current, phase: "loading" }));
    const { data, error } = await backend.from("transcripts").select("id,engine,language,segments,edited").eq("recording_id", recordingId).maybeSingle();
    if (!alive.current) return;
    if (error) setState({ phase: "error", transcript: null, progress: 0, message: "", error: "The transcript didn't load. Check your connection and try again." });
    else setState({ phase: data ? "ready" : "none", transcript: data, progress: 0, message: "", error: "" });
  }, [recordingId]);

  useEffect(() => {
    load();
  }, [load]);

  const start = useCallback(async () => {
    if (!recordingId) return;
    const mine = (run.current += 1);
    setState((current) => ({ ...current, phase: "starting", error: "", progress: 0, message: "Starting" }));
    const started = await apiFetch("/api/jobs", { method: "POST", body: { type: "transcribe_scene", recordingId } });
    if (!alive.current || run.current !== mine) return;
    if (!started.ok) {
      setState((current) => ({ ...current, phase: "failed", error: started.data?.error ?? "The transcript couldn't be started. Try again." }));
      return;
    }
    const jobId = started.data.id;
    const deadline = Date.now() + GIVE_UP_MS;
    setState((current) => ({ ...current, phase: "working", message: "Waiting for the worker" }));
    while (alive.current && run.current === mine && Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, POLL_MS));
      if (!alive.current || run.current !== mine) return;
      const { data, error } = await backend.from("jobs").select("status,progress,message,error").eq("id", jobId).maybeSingle();
      if (error || !data) continue;
      if (data.status === "succeeded") {
        await load();
        return;
      }
      if (data.status === "failed" || data.status === "cancelled") {
        setState((current) => ({ ...current, phase: "failed", error: data.error || "The transcript couldn't be written. Try again." }));
        return;
      }
      setState((current) => ({ ...current, progress: data.progress ?? 0, message: data.message ?? "" }));
    }
    if (alive.current && run.current === mine) setState((current) => ({ ...current, phase: "failed", error: "The transcript is taking longer than expected. Try again in a minute." }));
  }, [recordingId, load]);

  // `segments` is the whole list, with the same times and corrected text.
  const saveSegments = useCallback(
    async (segments) => {
      const id = state.transcript?.id;
      if (!id) return { ok: false, message: "There is no transcript to save." };
      const { data, error } = await backend.from("transcripts").update({ segments }).eq("id", id).select("segments,edited").maybeSingle();
      if (error || !data) return { ok: false, message: "The correction couldn't be saved. Try again." };
      if (alive.current) setState((current) => ({ ...current, transcript: { ...current.transcript, segments: data.segments, edited: data.edited } }));
      return { ok: true };
    },
    [state.transcript?.id],
  );

  return { ...state, start, reload: load, saveSegments };
}
