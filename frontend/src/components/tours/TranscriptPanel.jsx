import { useEffect, useRef, useState } from "react";
import useTranscript from "../../hooks/useTranscript.js";
import { formatClock } from "../../lib/recorder.js";
import Orb from "../ui/Orb.jsx";

const MAX_SEGMENT_LENGTH = 2000;

function SegmentRow({ segment, index, onSave }) {
  const [text, setText] = useState(segment.text);
  const [status, setStatus] = useState("");
  // A newer saved version (after a reload or a new transcript) replaces what is in the box.
  useEffect(() => setText(segment.text), [segment.text]);

  async function commit() {
    const clean = text.trim();
    if (clean === segment.text) {
      setText(segment.text);
      return;
    }
    if (!clean) {
      setStatus("A line can't be empty.");
      return;
    }
    setStatus("Saving...");
    const result = await onSave(index, clean);
    setStatus(result.ok ? "Saved" : result.message);
  }

  return (
    <li className="transcript__row">
      <span className="transcript__time">{formatClock(segment.start_ms)}</span>
      <div>
        <label className="visually-hidden" htmlFor={`segment-${index}`}>
          Words spoken at {formatClock(segment.start_ms)}
        </label>
        <textarea id={`segment-${index}`} rows={Math.max(2, Math.ceil(text.length / 70))} value={text} maxLength={MAX_SEGMENT_LENGTH} onChange={(event) => { setText(event.target.value); setStatus(""); }} onBlur={commit} />
        {status ? (
          <span className="transcript__status" role="status">
            {status}
          </span>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The written transcript of a scene's recording. After a recording is saved here, `autoStart`
 * writes it at once; otherwise a button starts it. The creator can correct wording line by line.
 * Timing is fixed, because highlights are timed from it.
 */
export default function TranscriptPanel({ recordingId, autoStart = false }) {
  const transcript = useTranscript(recordingId);
  const started = useRef(null);

  useEffect(() => {
    if (autoStart && recordingId && transcript.phase === "none" && started.current !== recordingId) {
      started.current = recordingId;
      transcript.start();
    }
  }, [autoStart, recordingId, transcript.phase]);

  if (!recordingId) return <p className="acct-note">Record this scene and its words appear here.</p>;

  async function saveSegment(index, text) {
    const segments = transcript.transcript.segments.map((segment, i) => (i === index ? { ...segment, text } : segment));
    return transcript.saveSegments(segments);
  }

  return (
    <div className="transcript" data-testid="transcript">
      {transcript.phase === "loading" ? <p role="status">Loading the transcript...</p> : null}
      {transcript.phase === "error" ? (
        <div role="alert">
          <p>{transcript.error}</p>
          <button type="button" className="auth-button auth-button--ghost" onClick={transcript.reload}>
            Try again
          </button>
        </div>
      ) : null}
      {transcript.phase === "none" ? (
        <div>
          <p className="acct-note">This recording has no written transcript yet. It is created from your voice, in English.</p>
          <button type="button" className="auth-button auth-button--primary" onClick={transcript.start}>
            Write the transcript
          </button>
        </div>
      ) : null}
      {transcript.phase === "starting" || transcript.phase === "working" ? (
        <div role="status" aria-busy="true">
          <p className="orb-line">
            <Orb state="listening" size={20} label="Writing the transcript" decorative />
            <span>
              {transcript.message || "Working"} ({transcript.progress}%)
            </span>
          </p>
          <progress max="100" value={transcript.progress} aria-label="Transcript progress" />
        </div>
      ) : null}
      {transcript.phase === "failed" ? (
        <div role="alert">
          <p>{transcript.error}</p>
          <button type="button" className="auth-button auth-button--primary" onClick={transcript.start}>
            Try again
          </button>
        </div>
      ) : null}
      {transcript.phase === "ready" ? (
        <div>
          {transcript.transcript.engine === "local-test" ? (
            <p className="acct-note" role="status">
              This is placeholder text from a local test, not your speech.
            </p>
          ) : (
            <p className="acct-note">Fix any word the computer got wrong. The timing stays as it was.</p>
          )}
          <ol className="transcript__list">
            {transcript.transcript.segments.map((segment, index) => (
              <SegmentRow key={`${segment.start_ms}-${index}`} segment={segment} index={index} onSave={saveSegment} />
            ))}
          </ol>
          <button type="button" className="auth-button auth-button--ghost" onClick={transcript.start}>
            Write the transcript again
          </button>
          <p className="acct-note">Writing it again replaces your corrections.</p>
        </div>
      ) : null}
    </div>
  );
}
