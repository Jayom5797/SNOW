import { useCallback, useEffect, useState } from "react";
import { withoutWorkspace } from "../lib/workspace.js";
import { Link, useNavigate } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import { formatDate } from "../lib/account.js";
import { backend } from "../lib/backend.js";

const VISIBILITY_LABELS = { private: "Private", unlisted: "Unlisted", public: "Public" };

// status: "loading", "ready", "error"
function useTourList() {
  const [state, setState] = useState({ status: "loading", tours: [], repositories: [] });
  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    const [tours, repositories] = await Promise.all([
      backend.from("tours").select("id,title,visibility,updated_at,repository:repositories!repository_id(github_owner,github_name)").order("updated_at", { ascending: false }).limit(200),
      backend.from("repositories").select("id,github_owner,github_name,snapshots(status)").order("created_at", { ascending: false }).limit(200),
    ]);
    if (tours.error || repositories.error) {
      setState({ status: "error", tours: [], repositories: [] });
      return;
    }
    // A tour needs a finished import to point at.
    const ready = withoutWorkspace(repositories.data).filter((repository) => repository.snapshots?.some((snapshot) => snapshot.status === "ready"));
    setState({ status: "ready", tours: tours.data, repositories: ready });
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

const CREATE_ERRORS = {
  no_ready_snapshot: "That repository has no finished import yet. Import it from the dashboard first.",
};

function CreatePanel({ repositories }) {
  const navigate = useNavigate();
  const [repositoryId, setRepositoryId] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const chosen = repositoryId || repositories[0]?.id || "";

  async function submit(event) {
    event.preventDefault();
    if (busy || !chosen || !title.trim()) return;
    setBusy(true);
    setProblem("");
    const { data, error } = await backend.rpc("create_tour", { p_repository_id: chosen, p_title: title.trim() });
    setBusy(false);
    if (error) {
      const known = Object.keys(CREATE_ERRORS).find((code) => String(error.message).includes(code));
      setProblem(known ? CREATE_ERRORS[known] : "The tour couldn't be created. Check your connection and try again.");
      return;
    }
    navigate(`/tours/${data}`);
  }

  if (repositories.length === 0) {
    return (
      <section className="acct-panel" aria-labelledby="create-title">
        <header className="acct-panel__head">
          <h2 id="create-title">Create a tour</h2>
        </header>
        <div className="acct-empty">
          <p>You need an imported repository to build a tour.</p>
          <p>
            <Link to="/dashboard">Import one on the dashboard</Link>, then come back.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="acct-panel" aria-labelledby="create-title">
      <header className="acct-panel__head">
        <h2 id="create-title">Create a tour</h2>
      </header>
      <form className="import-form" onSubmit={submit}>
        <div className="auth-field">
          <label htmlFor="tour-repository">Repository</label>
          <select id="tour-repository" value={chosen} onChange={(event) => setRepositoryId(event.target.value)} disabled={busy}>
            {repositories.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.github_owner}/{repository.github_name}
              </option>
            ))}
          </select>
          <p className="auth-field__hint">The tour points at the latest finished import of this repository.</p>
        </div>
        <div className="auth-field">
          <label htmlFor="tour-title">Title</label>
          <input id="tour-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="How an uploaded CSV becomes a report" autoComplete="off" disabled={busy} />
        </div>
        <FormMessage kind="error">{problem}</FormMessage>
        <button type="submit" className="auth-button auth-button--primary acct-submit" disabled={busy || !title.trim()} aria-busy={busy}>
          {busy ? "Creating…" : "Create tour"}
        </button>
      </form>
    </section>
  );
}

function TourRow({ tour, onDeleted }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function remove() {
    setBusy(true);
    setProblem("");
    const { data, error } = await backend.from("tours").delete().eq("id", tour.id).select("id");
    setBusy(false);
    if (error || !data?.length) {
      setProblem("The tour couldn't be deleted. Try again.");
      return;
    }
    onDeleted();
  }

  return (
    <li className="tour-row">
      <div className="tour-row__main">
        <Link to={`/tours/${tour.id}`}>{tour.title}</Link>
        <span>
          {tour.repository ? `${tour.repository.github_owner}/${tour.repository.github_name}, ` : ""}
          {VISIBILITY_LABELS[tour.visibility] ?? tour.visibility}, updated {formatDate(tour.updated_at)}
        </span>
      </div>
      {confirming ? (
        <div className="tour-row__confirm" role="group" aria-label={`Delete ${tour.title}`}>
          <p>Delete this tour and its draft? This can't be undone.</p>
          <button type="button" className="auth-button auth-button--ghost" onClick={remove} disabled={busy} aria-busy={busy}>
            {busy ? "Deleting…" : "Delete tour"}
          </button>
          <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirming(false)} disabled={busy}>
            Keep it
          </button>
          {problem ? <p role="alert">{problem}</p> : null}
        </div>
      ) : (
        <button type="button" className="auth-button auth-button--ghost tour-row__delete" onClick={() => setConfirming(true)} aria-label={`Delete ${tour.title}`}>
          Delete
        </button>
      )}
    </li>
  );
}

export default function ToursPage() {
  const list = useTourList();
  return (
    <AccountLayout title="Tours" intro="A tour is a set of scenes, each with a diagram that points at real code.">
      {() => (
        <div className="acct-sections acct-sections--wide">
          {list.status === "ready" ? <CreatePanel repositories={list.repositories} /> : null}
          <section className="acct-panel" aria-labelledby="tours-title" aria-busy={list.status === "loading"}>
            <header className="acct-panel__head">
              <h2 id="tours-title">Your tours</h2>
              {list.status === "ready" ? <span className="acct-panel__count">{list.tours.length === 1 ? "1 tour" : `${list.tours.length} tours`}</span> : null}
            </header>
            {list.status === "loading" ? <p role="status">Loading your tours…</p> : null}
            {list.status === "error" ? (
              <div role="alert">
                <p>Your tours didn't load. Check your connection and try again.</p>
                <button type="button" className="auth-button auth-button--ghost" onClick={list.reload}>
                  Try again
                </button>
              </div>
            ) : null}
            {list.status === "ready" && list.tours.length === 0 ? (
              <div className="acct-empty">
                <p>You haven't made a tour yet.</p>
                <p>Create one above. It starts empty, and you add scenes one at a time.</p>
              </div>
            ) : null}
            {list.status === "ready" && list.tours.length > 0 ? (
              <ul className="tour-list">
                {list.tours.map((tour) => (
                  <TourRow key={tour.id} tour={tour} onDeleted={list.reload} />
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      )}
    </AccountLayout>
  );
}
