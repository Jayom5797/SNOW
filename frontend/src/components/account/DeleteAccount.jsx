import { useCallback, useEffect, useRef, useState } from "react";
import Dialog from "../ui/Dialog.jsx";
import Orb from "../ui/Orb.jsx";
import { apiFetch } from "../../lib/api.js";
import { backend } from "../../lib/backend.js";
import { DELETE_PHRASE, deletionView, phraseMatches } from "../../lib/accountDeletion.js";

const POLL_MS = 2500;
/** Settings: delete the account and everything in it. A popup asks for the phrase, then follows the job until it is done. */
export default function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [jobId, setJobId] = useState(null);
  const [view, setView] = useState({ state: "idle", text: "" });
  const seen = useRef(false);
  const start = useCallback(async () => {
    setError("");
    setView({ state: "working", text: "Starting" });
    const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "delete_account", confirm: DELETE_PHRASE } });
    if (!answer.ok) {
      setView({ state: "idle", text: "" });
      return setError(answer.data?.error ?? "The deletion couldn't be started. Try again in a moment.");
    }
    seen.current = false;
    setJobId(answer.data.id);
    return undefined;
  }, []);
  useEffect(() => {
    if (!jobId) return undefined;
    let cancelled = false;
    let timer;
    const tick = async () => {
      const row = await backend.from("jobs").select("id,status,message,error").eq("id", jobId).maybeSingle();
      if (cancelled) return;
      // Once the account is gone the data service refuses the request (no row, or an error): after a row was seen, that means it is done.
      const gone = row.error || !row.data;
      if (!gone) seen.current = true;
      const next = deletionView(gone ? null : row.data, seen.current);
      setView(next);
      if (next.state === "working") timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId]);
  const working = view.state === "working";
  const done = view.state === "done";
  function close() {
    if (working) return;
    if (done) {
      backend.auth.signOut().catch(() => {});
      window.location.assign("/");
      return;
    }
    setOpen(false);
    setTyped("");
    setView({ state: "idle", text: "" });
    setJobId(null);
  }
  return (
    <section className="acct-section acct-section--danger" aria-labelledby="delete-title" data-testid="delete-account">
      <h2 id="delete-title">Delete my account</h2>
      <p className="acct-note">Removes your account and everything in it: repositories, tours, diagrams, recordings, pictures, exported videos and share links. This cannot be undone.</p>
      <button type="button" className="auth-button auth-button--ghost" onClick={() => setOpen(true)}>
        Delete my account...
      </button>
      {open ? (
        <Dialog
          title={done ? "Your account was deleted" : "Delete your account?"}
          onClose={close}
          testid="delete-account-dialog"
          actions={
            done ? (
              <button type="button" className="auth-button auth-button--primary" onClick={close}>
                Go to the home page
              </button>
            ) : (
              <>
                <button type="button" className="auth-button auth-button--ghost" onClick={close} disabled={working}>
                  Keep my account
                </button>
                <button type="button" className="auth-button auth-button--danger" onClick={start} disabled={!phraseMatches(typed) || working} data-testid="delete-account-confirm">
                  {working ? "Deleting..." : "Delete everything"}
                </button>
              </>
            )
          }
        >
          {done ? (
            <p>Everything you owned is gone, and so is your sign-in. Thank you for trying SNOW.</p>
          ) : (
            <>
              <p>
                Your tours, recordings, pictures, exported videos and share links will stop working for everyone. Videos you saved to your own computer are not touched.
              </p>
              <div className="auth-field">
                <label htmlFor="delete-phrase">
                  Type <strong>{DELETE_PHRASE}</strong> to confirm
                </label>
                <input id="delete-phrase" type="text" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" disabled={working} />
              </div>
              {working ? (
                <p className="acct-note" role="status">
                  <Orb size={20} /> {view.text}
                </p>
              ) : null}
              {view.state === "failed" ? (
                <p className="auth-message auth-message--error" role="alert">
                  {view.text}
                </p>
              ) : null}
              {error ? (
                <p className="auth-message auth-message--error" role="alert">
                  {error}
                </p>
              ) : null}
            </>
          )}
        </Dialog>
      ) : null}
    </section>
  );
}