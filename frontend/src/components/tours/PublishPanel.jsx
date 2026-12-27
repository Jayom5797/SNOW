import { useState } from "react";
import usePublishing from "../../hooks/usePublishing.js";
import InsightsPanel from "./InsightsPanel.jsx";
import { formatDate } from "../../lib/account.js";

const VISIBILITY = {
  unlisted: { label: "Unlisted", help: "Anyone who has the link can watch. The tour is not listed anywhere." },
  public: { label: "Public", help: "Anyone who has the link can watch. A public list of tours is not built yet, so for now this works like Unlisted." },
};

/**
 * Publishing a tour. It shows what is wrong or unfinished, lets the creator choose who can watch,
 * and publishes an immutable version. Viewers always get the newest version. Making the tour
 * private again closes the link without deleting any version.
 */
export default function PublishPanel({ tourId, content, pinnedSnapshotId, saveState }) {
  const publishing = usePublishing(tourId, content, pinnedSnapshotId);
  const [choice, setChoice] = useState("unlisted");
  const [confirmingPrivate, setConfirmingPrivate] = useState(false);
  const [copied, setCopied] = useState(false);

  if (publishing.status === "loading") return <p role="status">Checking the tour...</p>;
  if (publishing.status === "error") {
    return (
      <div role="alert">
        <p>The publishing details didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={publishing.reload}>
          Try again
        </button>
      </div>
    );
  }

  const { tour, versions, checks } = publishing;
  const latest = versions[0] ?? null;
  const live = tour.visibility !== "private" && latest;
  const link = `${window.location.origin}/t/${tour.slug}`;
  const saved = saveState === "saved";
  const blocked = checks.errors.length > 0 || !saved || publishing.busy;
  const changed = latest && publishing.revision !== latest.draft_revision;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="publish" data-testid="publish">
      {live ? (
        <div className="publish__live" data-testid="publish-live">
          <p role="status">
            <strong>{VISIBILITY[tour.visibility]?.label ?? tour.visibility}</strong>: version {latest.version} is live, published {formatDate(latest.created_at)}.
            {changed ? " The draft has changes that viewers can't see yet." : ""}
          </p>
          <p className="acct-note" data-testid="publish-video" role="status">
            {publishing.video.phase === "ready" ? "Viewers watch a video file of this version, with the camera, pointer and captions in it. They can still open the interactive player from the page." : null}
            {publishing.video.phase === "working" ? `Making the video the link plays (${Math.round(publishing.video.progress)}%${publishing.video.message ? `, ${publishing.video.message.toLowerCase()}` : ""}). Until it is ready, viewers see the live player.` : null}
            {publishing.video.phase === "failed" ? `The video for the link wasn't made: ${publishing.video.message} Viewers see the live player instead.` : null}
            {publishing.video.phase === "idle" ? "This version has no video file yet, so viewers see the live player." : null}
            {publishing.video.phase === "failed" || publishing.video.phase === "idle" ? (
              <>
                {" "}
                <button type="button" className="auth-button auth-button--ghost" onClick={publishing.makeVideo} data-testid="make-link-video">
                  Make the video
                </button>
              </>
            ) : null}
          </p>
          <div className="publish__link">
            <label htmlFor="share-link">Share link</label>
            <div>
              <input id="share-link" type="text" readOnly value={link} onFocus={(event) => event.target.select()} />
              <button type="button" className="auth-button auth-button--ghost" onClick={copy}>
                {copied ? "Copied" : "Copy link"}
              </button>
              <a className="auth-button auth-button--ghost" href={link} target="_blank" rel="noreferrer">
                Open the public page
              </a>
            </div>
          </div>
        </div>
      ) : latest ? (
        <p className="acct-note" data-testid="publish-private">
          This tour is private, so nobody can watch it. Your latest version (version {latest.version}) is kept. Publish again to share it.
        </p>
      ) : (
        <p className="acct-note">This tour hasn't been published. Publishing makes a copy that viewers watch, without an account. Later edits stay in your draft until you publish again.</p>
      )}

      <section aria-label="Checks before publishing" className="publish__checks">
        <h3>Before you publish</h3>
        {checks.errors.length === 0 && checks.warnings.length === 0 ? <p data-testid="checks-clear">Everything looks ready.</p> : null}
        {checks.errors.length > 0 ? (
          <div role="alert" data-testid="checks-errors">
            <p>
              <strong>Fix these first:</strong>
            </p>
            <ul>
              {checks.errors.map((item, index) => (
                <li key={`e${index}`}>{item.message}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {checks.warnings.length > 0 ? (
          <div data-testid="checks-warnings">
            <p>
              <strong>You can publish anyway, but:</strong>
            </p>
            <ul>
              {checks.warnings.map((item, index) => (
                <li key={`w${index}`}>{item.message}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <fieldset className="publish__who">
        <legend>Who can watch</legend>
        {Object.entries(VISIBILITY).map(([value, info]) => (
          <label key={value}>
            <input type="radio" name="publish-visibility" checked={choice === value} onChange={() => setChoice(value)} />
            <span>
              <strong>{info.label}</strong>
              <span className="publish__help">{info.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {!saved ? <p className="acct-note">Your latest changes are still saving. Publishing opens when they are saved.</p> : null}
      {publishing.message.text ? (
        <p className={`auth-message auth-message--${publishing.message.kind === "error" ? "error" : "info"}`} role={publishing.message.kind === "error" ? "alert" : "status"}>
          {publishing.message.text}
        </p>
      ) : null}
      <div className="scene-row__actions">
        <button type="button" className="auth-button auth-button--primary" disabled={blocked} aria-busy={publishing.busy} onClick={() => publishing.publish(choice)}>
          {publishing.busy ? "Publishing..." : `Publish version ${(latest?.version ?? 0) + 1}`}
        </button>
        {live ? (
          confirmingPrivate ? (
            <span role="group" aria-label="Confirm making the tour private">
              <button type="button" className="auth-button auth-button--ghost" onClick={() => { setConfirmingPrivate(false); publishing.makePrivate(); }}>
                Make it private
              </button>
              <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirmingPrivate(false)}>
                Keep it shared
              </button>
            </span>
          ) : (
            <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirmingPrivate(true)}>
              Stop sharing
            </button>
          )
        ) : null}
      </div>
      {confirmingPrivate ? <p className="acct-note">The link will stop working at once. You can publish again any time.</p> : null}

      {latest ? <InsightsPanel tourId={tourId} /> : null}
      {versions.length > 0 ? (
        <section aria-label="Versions" className="publish__versions">
          <h3>Versions</h3>
          <ol>
            {versions.map((version) => (
              <li key={version.version}>
                Version {version.version}, published {formatDate(version.created_at)}
                {version.version === latest.version && live ? " (live)" : ""}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
