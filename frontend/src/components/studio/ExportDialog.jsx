import useVideoExport from "../../hooks/useVideoExport.js";
import { lengthLabel, sizeLabel } from "../../lib/exportJob.js";
import Dialog from "../ui/Dialog.jsx";

const WHY = {
  never: "This video has not been published yet, so it is published first (as version 1) and shared by link. You can stop sharing it afterwards.",
  changed: "You have changes that are not in the newest published version. They are published first as a new version, then drawn.",
  private: "This video is private. It is drawn from its published page, so it is published again and shared by link for now. You can stop sharing it once the video is made.",
};

/**
 * "Export as MP4": the video is drawn on our server, frame by frame, at 1280 by 720 with its voice, and saved as one file you download.
 * It follows the job while it runs, and a closed window or a reload picks the same job up again.
 */
export default function ExportDialog({ tourId, onClose }) {
  const exporter = useVideoExport(tourId);
  const { status, facts, plan, job, phase, busy, message } = exporter;
  const working = phase === "working";
  const percent = Math.min(Math.max(job?.progress ?? 0, 0), 100);
  const done = phase === "done";
  return (
    <Dialog
      title="Export as MP4"
      onClose={onClose}
      testid="export-dialog"
      wide
      actions={
        <>
          <button type="button" className="auth-button auth-button--ghost" onClick={onClose} data-testid="export-close">
            {working ? "Close, keep working" : "Close"}
          </button>
          {working ? (
            <button type="button" className="auth-button auth-button--ghost" onClick={exporter.stop} data-testid="export-stop">
              Stop
            </button>
          ) : null}
          {done ? (
            <>
              <button type="button" className="auth-button auth-button--ghost" onClick={exporter.reset} data-testid="export-again">
                Export again
              </button>
              <button type="button" className="auth-button auth-button--primary" onClick={exporter.download} data-testid="export-download">
                Download MP4
              </button>
            </>
          ) : null}
          {phase === "failed" || phase === "stopped" ? (
            <button type="button" className="auth-button auth-button--primary" onClick={exporter.reset} data-testid="export-retry">
              Try again
            </button>
          ) : null}
          {status === "ready" && !working && !done && phase !== "failed" && phase !== "stopped" ? (
            <button type="button" className="auth-button auth-button--primary" onClick={exporter.start} disabled={busy || !plan} data-testid="export-start">
              {busy ? "Starting..." : plan?.needsPublish ? "Publish and export" : "Export MP4"}
            </button>
          ) : null}
        </>
      }
    >
      {status === "loading" ? <p role="status">Checking your video...</p> : null}
      {status === "error" ? (
        <p role="alert">
          The video's details didn't load. Check your connection and{" "}
          <button type="button" className="acct-textbutton" onClick={exporter.reload}>
            try again
          </button>
          .
        </p>
      ) : null}
      {status === "ready" && !job ? (
        <>
          <p>
            <strong>{facts.title}</strong>
            {plan?.needsPublish ? ` will be exported as version ${plan.version}.` : ` is exported as version ${plan?.version}, the newest published version.`}
          </p>
          {plan?.needsPublish ? <p className="dialog__note" data-testid="export-why">{WHY[plan.reason]}</p> : null}
          <p>
            The video is drawn on our server, one frame at a time, at 1280 by 720 with its voice, and saved as one MP4 file. A 5 second video took about 40 seconds in our test, and longer videos take longer. You can close this window and come back: the video keeps being made.
          </p>
        </>
      ) : null}
      {working ? (
        <div className="export-progress" data-testid="export-progress">
          <p role="status" aria-live="polite">{job.message || "Working"}</p>
          <div className="export-progress__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="How much of the video is made">
            <span style={{ width: `${percent}%` }} />
          </div>
          <p className="dialog__note">{percent}% done. You can close this window: the video keeps being made, and this page remembers it.</p>
        </div>
      ) : null}
      {done ? (
        <div data-testid="export-done">
          <p role="status">
            <strong>Your video is ready.</strong> {lengthLabel(job.result?.duration_ms)} long, {sizeLabel(job.result?.size_bytes)}, 1280 by 720, MP4.
          </p>
          <p className="dialog__note">The download link lasts an hour. The file is kept for 7 days, and Export again makes a new one.</p>
        </div>
      ) : null}
      {phase === "failed" ? (
        <p className="auth-message auth-message--error" role="alert" data-testid="export-failed">
          {job.error || "The video couldn't be made."}
        </p>
      ) : null}
      {phase === "stopped" ? <p role="status">You stopped this export. Nothing was saved.</p> : null}
      {message ? (
        <p className="auth-message auth-message--error" role="alert" data-testid="export-message">
          {message}
        </p>
      ) : null}
    </Dialog>
  );
}