import { useEffect, useState } from "react";
import { backend } from "../lib/backend.js";

// The words of a recording's transcript with their times ({ w, s, e } in milliseconds), for the
// tools that read the narration: suggested highlights and cutting pauses. The words are what
// Amazon Transcribe heard and are never edited, so a corrected transcript does not change them.
// status: "loading", "none" (no transcript), "ready", "error"
const POLL_MS = 3000;
const POLL_TRIES = 40;

export default function useTranscriptWords(recordingId, refreshKey = 0) {
  const [state, setState] = useState({ status: "loading", words: [] });
  const [attempt, setAttempt] = useState(0);
  // A transcript is written a little after the recording is saved, so look again for a while.
  useEffect(() => {
    setAttempt(0);
  }, [recordingId, refreshKey]);
  useEffect(() => {
    if (state.status !== "none" || !recordingId || attempt >= POLL_TRIES) return undefined;
    const timer = setTimeout(() => setAttempt((value) => value + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [state.status, recordingId, attempt]);
  useEffect(() => {
    if (!recordingId) {
      setState({ status: "none", words: [] });
      return undefined;
    }
    let stale = false;
    if (attempt === 0) setState({ status: "loading", words: [] });
    backend.from("transcripts").select("words").eq("recording_id", recordingId).maybeSingle().then(({ data, error }) => {
      if (stale) return;
      if (error) setState({ status: "error", words: [] });
      else setState(data && Array.isArray(data.words) && data.words.length > 0 ? { status: "ready", words: data.words } : { status: "none", words: [] });
    });
    return () => {
      stale = true;
    };
  }, [recordingId, refreshKey, attempt]);
  return state;
}
