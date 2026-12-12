import { useMemo, useState } from "react";
import { findCuts } from "../../lib/pauses.js";
import { playWindow } from "../../lib/timeline.js";
import { formatClock } from "../../lib/recorder.js";

const PAUSES = [
  { value: 500, label: "0.5 seconds" },
  { value: 700, label: "0.7 seconds" },
  { value: 1000, label: "1 second" },
  { value: 1500, label: "1.5 seconds" },
];
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

/**
 * Finds long silences and filler words ("um", "uh") in the narration and offers to skip them.
 * The recording is never changed: the cuts are a list the player jumps over, and they can be
 * removed again. The creator sees what would be cut before anything is applied.
 */
export default function CutsPanel({ scene, words, wordsStatus, onApply, onClear, onSplit = null }) {
  const [splitMessage, setSplitMessage] = useState("");
  const [minPauseMs, setMinPauseMs] = useState(700);
  const [fillers, setFillers] = useState(true);
  const window = playWindow(scene);
  const found = useMemo(() => findCuts(words, { startMs: window.start, endMs: window.end }, { minPauseMs, fillers }), [words, window.start, window.end, minPauseMs, fillers]);
  const current = scene.cuts ?? [];
  const currentTotal = current.reduce((sum, cut) => sum + (cut.end_ms - cut.start_ms), 0);

  if (wordsStatus === "loading") return <p role="status">Loading the transcript...</p>;
  if (wordsStatus === "error") return <p role="alert">The transcript didn't load. Check your connection and reload the page.</p>;
  if (wordsStatus === "none") return <p className="acct-note">Write the transcript first (above). Pauses and filler words are found from the words it heard.</p>;

  return (
    <div className="tools" data-testid="cuts-panel">
      <p className="acct-note">Skip long silences and filler words so the narration is tighter. The recording is not changed, and you can put the parts back at any time.</p>
      <div className="tools-controls">
        <div className="auth-field">
          <label htmlFor="min-pause">Cut silences longer than</label>
          <select id="min-pause" value={minPauseMs} onChange={(event) => setMinPauseMs(Number(event.target.value))}>
            {PAUSES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <label className="player__check">
          <input type="checkbox" checked={fillers} onChange={(event) => setFillers(event.target.checked)} /> Cut filler words (um, uh, er)
        </label>
      </div>
      <p role="status" data-testid="cuts-preview">
        {found.cuts.length === 0
          ? "Nothing to cut with these settings."
          : `This would skip ${found.pauses} ${found.pauses === 1 ? "silence" : "silences"} and ${found.fillers} filler ${found.fillers === 1 ? "word" : "words"}, ${seconds(found.savedMs)} in all, so the scene plays ${seconds(window.length - found.savedMs)} instead of ${seconds(window.length)}.`}
      </p>
      {found.cuts.length > 0 ? (
        <ul className="tools-list" data-testid="cuts-found">
          {found.cuts.map((cut) => (
            <li key={cut.start_ms}>
              {formatClock(cut.start_ms)} to {formatClock(cut.end_ms)}, {seconds(cut.end_ms - cut.start_ms)}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="scene-row__actions">
        <button type="button" className="auth-button auth-button--primary" onClick={() => onApply(found.cuts)} disabled={found.cuts.length === 0}>
          {current.length > 0 ? "Replace the cuts with these" : "Skip these parts"}
        </button>
        {current.length > 0 ? (
          <button type="button" className="auth-button auth-button--ghost" onClick={onClear}>
            Put everything back
          </button>
        ) : null}
        {onSplit && (found.cuts.length > 0 || current.length > 0) ? (
          <button type="button" className="auth-button auth-button--ghost" data-testid="cuts-split" onClick={() => setSplitMessage(onSplit(current.length > 0 ? current : found.cuts) ?? "")} title="Remove the skipped parts and make each part that is kept its own scene">
            {current.length > 0 ? "Split into scenes at the skipped parts" : "Skip these and split into scenes"}
          </button>
        ) : null}
      </div>
      {splitMessage ? <p role="status" className="acct-note">{splitMessage}</p> : null}
      {current.length > 0 ? (
        <p className="acct-note" data-testid="cuts-current">
          Skipping {current.length} {current.length === 1 ? "part" : "parts"} now, {seconds(currentTotal)} in all.
        </p>
      ) : null}
    </div>
  );
}
