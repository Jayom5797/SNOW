import { useEffect, useRef, useState } from "react";
import { NAME_MAX, NOTE_MAX, checkNote } from "../../lib/feedback.js";
import { formatClock } from "../../lib/recorder.js";

/**
 * The form a viewer uses to pin a note to a moment. `target` is { sceneNumber, sceneTitle, atMs }, fixed when the form was
 * opened, so the note keeps its moment even if the tour keeps playing. `onSend(body, name)` answers { ok, message }.
 * `sent` is what this viewer has already sent on this visit; the viewer cannot read anyone else's notes.
 */
export default function FeedbackPrompt({ target, onSend, onClose, sent }) {
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    box.current?.focus();
  }, []);
  // Escape closes the form wherever the focus is. After a note is sent the button that had it is disabled, so the focus can be on the page.
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const checked = checkNote(body, name);
    if (!checked.ok) return setMessage(checked.message);
    setBusy(true);
    setMessage("");
    const result = await onSend(checked.body, checked.name);
    setBusy(false);
    if (!result.ok) return setMessage(result.message);
    setBody("");
    setDone(true);
    return undefined;
  }

  return (
    <section className="player__note" aria-labelledby="note-title" data-testid="note-form">
      <h3 id="note-title">
        Note for {formatClock(target.atMs)} in scene {target.sceneNumber}, {target.sceneTitle}
      </h3>
      {done ? (
        <p role="status" data-testid="note-sent">
          Sent. The author will see it. You can write another, or close this.
        </p>
      ) : null}
      <form onSubmit={submit}>
        <div className="auth-field">
          <label htmlFor="note-body">What is unclear or wrong here?</label>
          <textarea id="note-body" ref={box} rows={3} maxLength={NOTE_MAX} value={body} onChange={(event) => { setBody(event.target.value); setDone(false); }} disabled={busy} />
          <span className="acct-note">
            {body.length} of {NOTE_MAX}
          </span>
        </div>
        <div className="auth-field">
          <label htmlFor="note-name">Your name (optional)</label>
          <input id="note-name" type="text" maxLength={NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" disabled={busy} />
        </div>
        <p className="acct-note">Only the author can read notes. Do not write anything private, because there is no account and no way to take a note back.</p>
        <div className="player__note-actions">
          <button type="submit" className="auth-button auth-button--primary" disabled={busy || body.trim().length === 0}>
            {busy ? "Sending..." : "Send the note"}
          </button>
          <button type="button" className="auth-button auth-button--ghost" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
        {message ? (
          <p className="auth-message auth-message--error" role="alert">
            {message}
          </p>
        ) : null}
      </form>
      {sent.length > 0 ? (
        <div>
          <h4>Notes you sent on this visit</h4>
          <ul className="player__note-list" data-testid="notes-sent">
            {sent.map((note) => (
              <li key={note.id}>
                <span>
                  {formatClock(note.atMs)}, scene {note.sceneNumber}
                </span>{" "}
                {note.body}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
