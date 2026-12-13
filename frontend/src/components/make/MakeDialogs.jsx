import { Link } from "react-router-dom";
import Dialog from "../ui/Dialog.jsx";

const excerpt = (text, max = 240) => (text.length > max ? `${text.slice(0, max).trimEnd()}...` : text);

/** Before the helper starts: what it will do, in the person's own terms, and one button to go. */
export function StartDialog({ repository, brief, lengthLabel, automatic, voiceName, busy, error, onStart, onClose }) {
  return (
    <Dialog
      title="Ready to make this video?"
      onClose={busy ? () => {} : onClose}
      testid="start-dialog"
      actions={
        <>
          <button type="button" className="auth-button auth-button--ghost" onClick={onClose} disabled={busy} data-testid="make-change">
            Change something
          </button>
          <button type="button" className="auth-button auth-button--primary" onClick={onStart} disabled={busy} data-testid="make-confirm">
            {busy ? "Starting..." : "Start the plan"}
          </button>
        </>
      }
    >
      <dl className="dialog__facts">
        <div>
          <dt>About</dt>
          <dd>{repository}</dd>
        </div>
        <div>
          <dt>Your brief</dt>
          <dd>{excerpt(brief)}</dd>
        </div>
        <div>
          <dt>Length</dt>
          <dd>{lengthLabel}</dd>
        </div>
        <div>
          <dt>Voice</dt>
          <dd>{automatic ? `An AI voice (${voiceName}) reads it, and the video says so. You can record any scene yourself later.` : "You record your own voice, one scene at a time."}</dd>
        </div>
      </dl>
      <p className="dialog__note">The helper reads your code and plans the scenes. That usually takes under a minute. {automatic ? "The plan is accepted for you and the voices are made, so you only open the editor if something needs to change." : "You read the plan before anything is made."}</p>
      {error ? (
        <p className="auth-message auth-message--error" role="alert" data-testid="start-error">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}

/** Stopping a run that is going: it cannot be resumed, so it asks. */
export function CancelDialog({ busy, onKeep, onStop }) {
  return (
    <Dialog
      title="Stop the helper?"
      onClose={onKeep}
      testid="cancel-dialog"
      actions={
        <>
          <button type="button" className="auth-button auth-button--ghost" onClick={onKeep} disabled={busy}>
            Keep waiting
          </button>
          <button type="button" className="auth-button auth-button--primary" onClick={onStop} disabled={busy} data-testid="cancel-confirm">
            {busy ? "Stopping..." : "Stop the helper"}
          </button>
        </>
      }
    >
      <p>What it has read so far is thrown away. Nothing has been made, and you can start again with the same brief.</p>
    </Dialog>
  );
}

/** Rejecting a plan that is ready. */
export function RejectDialog({ onKeep, onReject }) {
  return (
    <Dialog
      title="Reject this plan?"
      onClose={onKeep}
      testid="reject-dialog"
      actions={
        <>
          <button type="button" className="auth-button auth-button--ghost" onClick={onKeep}>
            Keep the plan
          </button>
          <button type="button" className="auth-button auth-button--primary" onClick={onReject} data-testid="reject-confirm">
            Reject the plan
          </button>
        </>
      }
    >
      <p>Nothing has been made from it, so nothing is lost. You can start again with the same brief.</p>
    </Dialog>
  );
}

/** When the whole video has been made for the person: what to do with it. */
export function ReadyDialog({ tourId, voices, watch, edit, publish, onClose }) {
  return (
    <Dialog
      title="Your video is ready"
      onClose={onClose}
      testid="ready-dialog"
      actions={
        <>
          <button type="button" className="auth-button auth-button--ghost" onClick={onClose}>
            Stay here
          </button>
          <Link to={publish} className="auth-button auth-button--ghost" onClick={onClose}>
            Publish a link
          </Link>
          <Link to={edit} className="auth-button auth-button--ghost" onClick={onClose}>
            Edit it
          </Link>
          <Link to={watch} className="auth-button auth-button--primary" onClick={onClose} data-testid="ready-watch">
            Watch it
          </Link>
        </>
      }
    >
      <p>
        {voices} {voices === 1 ? "scene is" : "scenes are"} read by an AI voice, and the video says so. Watch it first. Open the editor only if something needs to change, and publish when you are happy with it.
      </p>
      <p className="dialog__note">Everything is private until you publish.</p>
    </Dialog>
  );
}