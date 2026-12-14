import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import useImportJob from "../hooks/useImportJob.js";
import Orb from "./ui/Orb.jsx";

const LIMITS_TEXT = "Public repositories only. Up to 5,000 text files, 1 MB per file and 100 MB of text in total. PNG, JPG, GIF and WebP images are kept too (up to 4 MB each, 300 per import). Other binary files are skipped.";
const STUCK_AFTER_MS = 20 * 60 * 1000;

function Status({ job, onCancel, onDismiss, onRetry }) {
  const age = Date.now() - new Date(job.started_at ?? job.created_at).getTime();
  const name = job.input?.owner ? `${job.input.owner}/${job.input.name}` : "the repository";

  if (job.status === "queued" || job.status === "running") {
    return (
      <div className="import-status" role="status" aria-live="polite">
        <label htmlFor="import-progress" className="orb-line">
          <Orb state="searching" size={20} label="Importing" decorative />
          <span>
            {job.message || "Working"} ({job.progress ?? 0}%)
          </span>
        </label>
        <progress id="import-progress" max="100" value={job.progress ?? 0} />
        {age > STUCK_AFTER_MS ? <p>This is taking longer than usual. You can cancel it and try again.</p> : null}
        <button type="button" className="auth-button auth-button--ghost acct-submit" onClick={onCancel}>
          Cancel import
        </button>
      </div>
    );
  }
  if (job.status === "succeeded") {
    const result = job.result ?? {};
    return (
      <div className="import-status" role="status">
        <p>
          {result.reused ? `${name} is already imported at its latest commit.` : `Imported ${name}: ${result.files?.toLocaleString("en-US") ?? 0} files${result.images ? `, ${result.images.toLocaleString("en-US")} images` : ""}, ${result.symbols?.toLocaleString("en-US") ?? 0} symbols.`}
        </p>
        <p className="acct-panel__links">
          {result.repository_id ? <Link to={`/repositories/${result.repository_id}`}>Open {name}</Link> : null}
          <button type="button" className="acct-textbutton" onClick={onDismiss}>
            Import another
          </button>
        </p>
      </div>
    );
  }
  return (
    <div className="import-status" role="alert">
      <p>{job.status === "cancelled" ? "The import was cancelled." : job.error || "The import failed."}</p>
      <p className="acct-panel__links">
        {job.input?.url ? (
          <button type="button" className="acct-textbutton" onClick={() => onRetry(job.input.url)}>
            Try again
          </button>
        ) : null}
        <button type="button" className="acct-textbutton" onClick={onDismiss}>
          Dismiss
        </button>
      </p>
    </div>
  );
}

export default function ImportPanel({ onSucceeded, onActiveChange }) {
  const importJob = useImportJob({ onSucceeded });
  const [url, setUrl] = useState("");
  const busy = importJob.phase === "starting" || importJob.phase === "active";
  // The page around the panel says "nothing imported yet" only when nothing is on its way either.
  useEffect(() => {
    onActiveChange?.(busy);
  }, [busy, onActiveChange]);

  function submit(event) {
    event.preventDefault();
    if (!busy && url.trim()) importJob.start(url.trim());
  }

  return (
    <section className="acct-panel import-panel" aria-labelledby="import-title" aria-busy={importJob.phase === "loading"}>
      <header className="acct-panel__head">
        <h2 id="import-title">Import a repository</h2>
      </header>
      <form className="import-form" onSubmit={submit}>
        <div className="auth-field">
          <label htmlFor="import-url">GitHub repository address</label>
          <input
            id="import-url"
            type="text"
            inputMode="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://github.com/owner/name"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-describedby="import-hint"
          />
          <p className="auth-field__hint" id="import-hint">
            {LIMITS_TEXT}
          </p>
        </div>
        <button type="submit" className="auth-button auth-button--primary acct-submit" disabled={busy || !url.trim()} aria-busy={importJob.phase === "starting"}>
          {importJob.phase === "starting" ? "Starting…" : "Import repository"}
        </button>
      </form>
      {importJob.error ? (
        <p className="auth-message auth-message--error" role="alert">
          {importJob.error}
        </p>
      ) : null}
      {importJob.job ? (
        <Status
          job={importJob.job}
          onCancel={importJob.cancel}
          onDismiss={importJob.dismiss}
          onRetry={(retryUrl) => {
            setUrl(retryUrl);
            importJob.start(retryUrl);
          }}
        />
      ) : null}
    </section>
  );
}
