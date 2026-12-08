import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import ImportPanel from "../components/ImportPanel.jsx";
import { displayName, formatDate } from "../lib/account.js";
import { backend } from "../lib/backend.js";

// status: "loading", "ready", "error". `version` changes after an import finishes.
function useRepositories(version) {
  const [state, setState] = useState({ status: "loading", rows: [] });

  const load = useCallback(async () => {
    setState({ status: "loading", rows: [] });
    // Row-level security returns only this user's repositories.
    const { data, error } = await backend
      .from("repositories")
      .select("id, github_owner, github_name, default_branch, created_at")
      .order("created_at", { ascending: false });
    if (error) {
      setState({ status: "error", rows: [] });
      return;
    }
    setState({ status: "ready", rows: data ?? [] });
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  return { ...state, reload: load };
}

function RepositoriesPanel({ version }) {
  const repositories = useRepositories(version);
  const count = repositories.rows.length;

  return (
    <section className="acct-panel acct-panel--wide" aria-labelledby="repos-title" aria-busy={repositories.status === "loading"}>
      <header className="acct-panel__head">
        <h2 id="repos-title">Repositories</h2>
        {repositories.status === "ready" ? (
          <span className="acct-panel__count">{count === 1 ? "1 imported" : `${count} imported`}</span>
        ) : null}
      </header>

      {repositories.status === "loading" ? <p role="status">Loading your repositories…</p> : null}

      {repositories.status === "error" ? (
        <div role="alert">
          <p>Your repositories didn't load. Check your connection and try again.</p>
          <button type="button" className="auth-button auth-button--ghost" onClick={repositories.reload}>
            Try again
          </button>
        </div>
      ) : null}

      {repositories.status === "ready" && count === 0 ? (
        <div className="acct-empty">
          <p>You haven't imported a repository.</p>
          <p>
            Paste a public GitHub address above to import one. The{" "}
            <Link to={{ pathname: "/", hash: "#docs-status" }}>status list in the docs</Link> shows what works today.
          </p>
        </div>
      ) : null}

      {repositories.status === "ready" && count > 0 ? (
        <ul className="acct-repos">
          {repositories.rows.map((repository) => (
            <li key={repository.id}>
              <Link to={`/repositories/${repository.id}`}>
                {repository.github_owner}/{repository.github_name}
              </Link>
              <span>
                {repository.default_branch ? `${repository.default_branch}, ` : ""}
                added {formatDate(repository.created_at)},{" "}
                <a href={`https://github.com/${repository.github_owner}/${repository.github_name}`} target="_blank" rel="noreferrer">
                  on GitHub
                </a>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function AccountPanel({ user }) {
  return (
    <section className="acct-panel" aria-labelledby="account-title">
      <header className="acct-panel__head">
        <h2 id="account-title">Account</h2>
      </header>
      <dl className="acct-facts">
        <div>
          <dt>Email</dt>
          <dd>{user.email ?? "Not set"}</dd>
        </div>
        <div>
          <dt>Email status</dt>
          <dd>{user.emailVerified ? "Verified" : "Not verified"}</dd>
        </div>
        <div>
          <dt>Member since</dt>
          <dd>{formatDate(user.created_at)}</dd>
        </div>
      </dl>
      <p className="acct-panel__links">
        <Link to="/profile">View profile</Link>
        <Link to="/settings">Change settings</Link>
      </p>
    </section>
  );
}

export default function DashboardPage() {
  const [version, setVersion] = useState(0);
  return (
    <AccountLayout title="Dashboard" intro="Import a repository, then browse its files and Python code.">
      {(user) => (
        <>
          <p className="acct-greeting">Signed in as {displayName(user)}.</p>
          <ImportPanel onSucceeded={() => setVersion((current) => current + 1)} />
          <div className="acct-grid">
            <RepositoriesPanel version={version} />
            <AccountPanel user={user} />
          </div>
        </>
      )}
    </AccountLayout>
  );
}
