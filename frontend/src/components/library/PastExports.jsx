import { useCallback, useEffect, useState } from "react";
import { apiFetch, apiFetchBlob } from "../../lib/api.js";
import { backend } from "../../lib/backend.js";
import { downloadExport, EXPORT_KEEP_DAYS, pastExportRows } from "../../lib/pastExports.js";

const LABEL = { ready: "Ready", working: "Being made", failed: "Did not finish", expired: "Deleted after 14 days" };
/** The MP4 files the person exported lately, with a Download button for each that is still kept. */
export default function PastExports() {
  const [state, setState] = useState({ status: "loading", rows: [] });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const jobs = await backend.from("jobs").select("id,status,created_at,input,result").eq("type", "export_video").order("created_at", { ascending: false }).limit(30);
      if (cancelled) return;
      if (jobs.error) return setState({ status: "error", rows: [] });
      const ids = [...new Set((jobs.data ?? []).map((job) => job.input?.tourId).filter(Boolean))];
      const tours = ids.length ? await backend.from("tours").select("id,title").in("id", ids) : { data: [] };
      if (cancelled) return;
      const titles = Object.fromEntries((tours.data ?? []).map((tour) => [tour.id, tour.title]));
      setState({ status: "ready", rows: pastExportRows(jobs.data ?? [], titles) });
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const download = useCallback(async (id) => {
    setBusy(id);
    setMessage("");
    const done = await downloadExport(id, { apiFetch, apiFetchBlob });
    setBusy("");
    if (!done.ok) setMessage(done.message);
  }, []);
  return (
    <section className="library-exports" aria-labelledby="past-exports-title" data-testid="past-exports">
      <h2 id="past-exports-title">Exported videos</h2>
      <p className="acct-note">MP4 files from the Export window stay for {EXPORT_KEEP_DAYS} days.</p>
      {state.status === "loading" ? <p className="acct-note">Loading your exports...</p> : null}
      {state.status === "error" ? <p className="auth-message auth-message--error" role="alert">Your exports couldn't be loaded. Check your connection and reload the page.</p> : null}
      {state.status === "ready" && state.rows.length === 0 ? <p className="acct-note">Nothing exported yet. Open a tour in the studio and press Export.</p> : null}
      {state.rows.length > 0 ? (
        <ul className="library-exports__list">
          {state.rows.map((row) => (
            <li key={row.id} className="library-exports__row">
              <span className="library-exports__title">{row.title}</span>
              <span className="acct-note">
                <time dateTime={row.when}>{new Date(row.when).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</time> · {LABEL[row.state]}
                {row.sizeMb ? ` · ${row.sizeMb} MB` : ""}
              </span>
              {row.state === "ready" ? (
                <button type="button" className="auth-button auth-button--ghost" onClick={() => download(row.id)} disabled={busy === row.id}>
                  {busy === row.id ? "Preparing..." : `Download ${row.title}`}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {message ? (
        <p className="auth-message auth-message--error" role="alert">
          {message}
        </p>
      ) : null}
    </section>
  );
}