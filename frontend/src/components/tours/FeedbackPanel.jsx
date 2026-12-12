import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDate } from "../../lib/account.js";
import { openCount, sortPins } from "../../lib/feedback.js";
import { formatClock } from "../../lib/recorder.js";

/**
 * What viewers pinned to the published tour: where, what they wrote, and buttons to mark it done or remove it.
 * `scenes` is the draft's scenes, only to show a title; a note about a scene that has since been removed says so.
 */
export default function FeedbackPanel({ tourId, scenes, feedback }) {
  const [showResolved, setShowResolved] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const [message, setMessage] = useState("");

  if (feedback.status === "loading") return <p className="studio-note" role="status">Loading notes…</p>;
  if (feedback.status === "error") {
    return (
      <div role="alert" className="studio-note">
        <p>The notes didn't load. Check your connection and try again.</p>
        <button type="button" className="studio-btn" onClick={feedback.reload}>
          Try again
        </button>
      </div>
    );
  }
  const sorted = sortPins(feedback.pins);
  const open = openCount(feedback.pins);
  const shown = showResolved ? sorted : sorted.filter((pin) => !pin.resolved_at);
  const titleOf = (key) => {
    const index = scenes.findIndex((scene) => scene.key === key);
    return index < 0 ? null : { number: index + 1, title: scenes[index].title || "Untitled scene" };
  };

  async function toggle(pin) {
    setMessage("");
    const ok = await feedback.resolve(pin.id, !pin.resolved_at);
    if (!ok) setMessage("That change couldn't be saved. Check your connection and try again.");
  }
  async function remove(pin) {
    setMessage("");
    setConfirming(null);
    const ok = await feedback.remove(pin.id);
    if (!ok) setMessage("The note couldn't be deleted. Check your connection and try again.");
  }

  return (
    <div className="notes" data-testid="notes-panel">
      <p className="notes__summary" role="status">
        {feedback.pins.length === 0 ? "No notes yet." : open === 0 ? "Every note is resolved." : open === 1 ? "1 open note." : `${open} open notes.`}
      </p>
      {feedback.pins.length === 0 ? (
        <p className="studio-note">When someone watching your published link pins a note to a moment, it appears here. The page checks for new notes every 15 seconds.</p>
      ) : (
        <label className="notes__toggle">
          <input type="checkbox" checked={showResolved} onChange={(event) => setShowResolved(event.target.checked)} /> Show resolved notes
        </label>
      )}
      {message ? (
        <p className="studio-note" role="alert">
          {message}
        </p>
      ) : null}
      <ul className="notes__list">
        {shown.map((pin) => {
          const scene = titleOf(pin.scene_key);
          return (
            <li key={pin.id} data-testid="note" data-resolved={pin.resolved_at ? "true" : "false"}>
              <p className="notes__where">
                {scene ? `Scene ${scene.number}, ${scene.title}` : "A scene that was removed"} at {formatClock(pin.at_ms)}
              </p>
              <p className="notes__body">{pin.body}</p>
              <p className="notes__who">
                {pin.author_name ?? "A viewer"}, {formatDate(pin.created_at)}, version {pin.version}
              </p>
              <div className="notes__actions">
                {scene ? (
                  <Link to={`/tours/${tourId}/preview?scene=${encodeURIComponent(pin.scene_key)}`} className="studio-btn studio-btn--small">
                    Open the scene
                  </Link>
                ) : null}
                <button type="button" className="studio-btn studio-btn--small" onClick={() => toggle(pin)}>
                  {pin.resolved_at ? "Reopen" : "Mark resolved"}
                </button>
                {confirming === pin.id ? (
                  <>
                    <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={() => remove(pin)}>
                      Delete this note
                    </button>
                    <button type="button" className="studio-btn studio-btn--small" onClick={() => setConfirming(null)}>
                      Keep it
                    </button>
                  </>
                ) : (
                  <button type="button" className="studio-btn studio-btn--small" onClick={() => setConfirming(pin.id)}>
                    Delete
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
