import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import useDiagrams, { describeDiagram } from "../hooks/useDiagrams.js";
import { formatDate } from "../lib/account.js";
import { backend } from "../lib/backend.js";
import { createDiagram, duplicateDiagram } from "../lib/diagramLibrary.js";

// Repositories that have a finished import, because a diagram points at one.
function useReadyRepositories() {
  const [state, setState] = useState({ status: "loading", repositories: [] });
  useEffect(() => {
    let stale = false;
    backend
      .from("repositories")
      .select("id,github_owner,github_name,snapshots(status)")
      .order("created_at", { ascending: false })
      .limit(200)
      .then(({ data, error }) => {
        if (stale) return;
        if (error) setState({ status: "error", repositories: [] });
        else setState({ status: "ready", repositories: data.filter((repository) => repository.snapshots?.some((snapshot) => snapshot.status === "ready")) });
      });
    return () => {
      stale = true;
    };
  }, []);
  return state;
}

function CreatePanel({ repositories }) {
  const navigate = useNavigate();
  const [repositoryId, setRepositoryId] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const chosen = repositoryId || repositories[0]?.id || "";

  async function submit(event) {
    event.preventDefault();
    if (busy || !chosen || !name.trim()) return;
    setBusy(true);
    setProblem("");
    const result = await createDiagram(chosen, name);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.message);
      return;
    }
    navigate(`/diagrams/${result.id}`);
  }

  if (repositories.length === 0) {
    return (
      <section className="acct-panel" aria-labelledby="create-diagram-title">
        <header className="acct-panel__head">
          <h2 id="create-diagram-title">Create a diagram</h2>
        </header>
        <div className="acct-empty">
          <p>You need an imported repository to draw a diagram of it.</p>
          <p>
            <Link to="/dashboard">Import one on the dashboard</Link>, then come back.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="acct-panel" aria-labelledby="create-diagram-title">
      <header className="acct-panel__head">
        <h2 id="create-diagram-title">Create a diagram</h2>
      </header>
      <form className="import-form" onSubmit={submit}>
        <div className="auth-field">
          <label htmlFor="diagram-repository">Repository</label>
          <select id="diagram-repository" value={chosen} onChange={(event) => setRepositoryId(event.target.value)} disabled={busy}>
            {repositories.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.github_owner}/{repository.github_name}
              </option>
            ))}
          </select>
          <p className="auth-field__hint">Its code references point at the latest finished import of this repository.</p>
        </div>
        <div className="auth-field">
          <label htmlFor="diagram-new-name">Name</label>
          <input id="diagram-new-name" type="text" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Upload and cleaning flow" autoComplete="off" disabled={busy} />
        </div>
        <FormMessage kind="error">{problem}</FormMessage>
        <button type="submit" className="auth-button auth-button--primary acct-submit" disabled={busy || !name.trim()} aria-busy={busy}>
          {busy ? "Creating..." : "Create diagram"}
        </button>
      </form>
    </section>
  );
}

function DiagramRow({ diagram, onChanged }) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function copy() {
    setBusy(true);
    setProblem("");
    const result = await duplicateDiagram(diagram);
    setBusy(false);
    if (!result.ok) setProblem(result.message);
    else navigate(`/diagrams/${result.id}`);
  }

  async function askToDelete() {
    setBusy(true);
    setProblem("");
    const usage = await backend.rpc("diagram_usage", { p_diagram_id: diagram.id });
    setBusy(false);
    if (usage.error) {
      setProblem("Couldn't check whether this diagram is in use. Try again.");
      return;
    }
    if (usage.data > 0) {
      setProblem(`This diagram is used in ${usage.data === 1 ? "1 scene" : `${usage.data} scenes`}. Choose another diagram in ${usage.data === 1 ? "that scene" : "those scenes"} first, then delete it.`);
      return;
    }
    setConfirming(true);
  }

  async function remove() {
    setBusy(true);
    setProblem("");
    const { data, error } = await backend.from("diagrams").delete().eq("id", diagram.id).select("id");
    setBusy(false);
    if (error || !data?.length) {
      setProblem("The diagram couldn't be deleted. Try again.");
      return;
    }
    onChanged();
  }

  return (
    <li className="tour-row">
      <div className="tour-row__main">
        <Link to={`/diagrams/${diagram.id}`}>{diagram.name}</Link>
        <span>
          {diagram.repository ? `${diagram.repository.github_owner}/${diagram.repository.github_name}, ` : ""}
          {describeDiagram(diagram.content)}, updated {formatDate(diagram.updated_at)}
        </span>
      </div>
      {confirming ? (
        <div className="tour-row__confirm" role="group" aria-label={`Delete ${diagram.name}`}>
          <p>Delete this diagram? This can't be undone.</p>
          <button type="button" className="auth-button auth-button--ghost" onClick={remove} disabled={busy} aria-busy={busy}>
            {busy ? "Deleting..." : "Delete diagram"}
          </button>
          <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirming(false)} disabled={busy}>
            Keep it
          </button>
        </div>
      ) : (
        <div className="scene-row__actions">
          <button type="button" className="auth-button auth-button--ghost" onClick={copy} disabled={busy} aria-label={`Copy ${diagram.name}`}>
            Copy
          </button>
          <button type="button" className="auth-button auth-button--ghost" onClick={askToDelete} disabled={busy} aria-label={`Delete ${diagram.name}`}>
            Delete
          </button>
        </div>
      )}
      {problem ? (
        <p className="auth-message auth-message--error" role="alert">
          {problem}
        </p>
      ) : null}
    </li>
  );
}

export default function DiagramsPage() {
  const list = useDiagrams();
  const repositories = useReadyRepositories();
  return (
    <AccountLayout title="Diagrams" intro="Your library. Draw a diagram once, then use it in as many scenes as you like.">
      {() => (
        <div className="acct-sections acct-sections--wide">
          {repositories.status === "ready" ? <CreatePanel repositories={repositories.repositories} /> : null}
          <section className="acct-panel" aria-labelledby="diagrams-title" aria-busy={list.status === "loading"}>
            <header className="acct-panel__head">
              <h2 id="diagrams-title">Your diagrams</h2>
              {list.status === "ready" ? <span className="acct-panel__count">{list.diagrams.length === 1 ? "1 diagram" : `${list.diagrams.length} diagrams`}</span> : null}
            </header>
            {list.status === "loading" ? <p role="status">Loading your diagrams...</p> : null}
            {list.status === "error" ? (
              <div role="alert">
                <p>Your diagrams didn't load. Check your connection and try again.</p>
                <button type="button" className="auth-button auth-button--ghost" onClick={list.reload}>
                  Try again
                </button>
              </div>
            ) : null}
            {list.status === "ready" && list.diagrams.length === 0 ? (
              <div className="acct-empty">
                <p>You haven't made a diagram yet.</p>
                <p>Create one above, or add one from inside a scene.</p>
              </div>
            ) : null}
            {list.status === "ready" && list.diagrams.length > 0 ? (
              <ul className="tour-list">
                {list.diagrams.map((diagram) => (
                  <DiagramRow key={diagram.id} diagram={diagram} onChanged={list.reload} />
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      )}
    </AccountLayout>
  );
}
