import AgentPanel from "../components/agents/AgentPanel.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import { formatDate } from "../lib/account.js";
import { apiFetch, apiFetchBlob, publicFetch } from "../lib/api.js";
import { highlightLines } from "../lib/highlight.js";
import { backend } from "../lib/backend.js";

const LEVEL_LABELS = { deep: "Deep", symbols: "Symbols", file: "Any file" };
const levelLabel = (file) => (file.language === "image" ? "Image" : LEVEL_LABELS[file.support_level]);

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
const LEVEL_HELP = {
  deep: "Functions, classes, methods and imports are extracted, and links between them are recorded.",
  symbols: "Definitions are extracted. Links are matched by name and marked lower confidence.",
  file: "Shown as text. You can point to a file and a range of lines.",
};
const MAX_LIST = 400;
const MAX_LINES = 3000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The Data API returns at most 1,000 rows a request, and a repository can have 5,000 files.
export async function loadAllFiles(snapshotId) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await backend
      .from("snapshot_files")
      .select("id,path,language,support_level,size_bytes,line_count")
      .eq("snapshot_id", snapshotId)
      .order("path")
      .range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

// status: "loading", "error", "missing", "empty" (no finished import yet), "ready"
function useRepository(id) {
  const [state, setState] = useState({ status: "loading" });
  const load = useCallback(async () => {
    if (!UUID.test(id)) {
      setState({ status: "missing" });
      return;
    }
    setState({ status: "loading" });
    try {
      const repository = await backend.from("repositories").select("id,github_owner,github_name,default_branch").eq("id", id).maybeSingle();
      if (repository.error) throw repository.error;
      if (!repository.data) {
        setState({ status: "missing" });
        return;
      }
      const snapshot = await backend
        .from("snapshots")
        .select("id,commit_sha,file_count,total_bytes,skipped,completed_at")
        .eq("repository_id", id)
        .eq("status", "ready")
        .order("completed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (snapshot.error) throw snapshot.error;
      if (!snapshot.data) {
        setState({ status: "empty", repository: repository.data });
        return;
      }
      const files = await loadAllFiles(snapshot.data.id);
      setState({ status: "ready", repository: repository.data, snapshot: snapshot.data, files });
    } catch {
      setState({ status: "error" });
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

function FileList({ files, selectedPath, onSelect }) {
  const [filter, setFilter] = useState("");
  const matches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? files.filter((file) => file.path.toLowerCase().includes(needle)) : files;
  }, [files, filter]);
  return (
    <section className="repo-files" aria-label="Files">
      <div className="auth-field">
        <label htmlFor="file-filter">Filter files</label>
        <input id="file-filter" type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Part of a file name" autoComplete="off" spellCheck={false} />
      </div>
      <p className="repo-files__count" role="status">
        {matches.length === files.length ? `${files.length.toLocaleString("en-US")} files` : `${matches.length.toLocaleString("en-US")} of ${files.length.toLocaleString("en-US")} files`}
      </p>
      {matches.length === 0 ? <p className="acct-note">No file matches that filter.</p> : null}
      <ul className="repo-files__list">
        {matches.slice(0, MAX_LIST).map((file) => (
          <li key={file.id}>
            <button type="button" onClick={() => onSelect(file.path)} aria-current={file.path === selectedPath ? "true" : undefined}>
              <span className="repo-files__path">{file.path}</span>
              <span className="repo-files__level">{levelLabel(file)}</span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length > MAX_LIST ? <p className="acct-note">Showing the first {MAX_LIST} matches. Type more of the name to narrow the list.</p> : null}
    </section>
  );
}

// `publicFilesUrl` (for example /api/public/tours/<slug>/file) reads the file through a published
// tour, with no sign-in. Without it the signed-in owner reads it from their own import.
function useFileText(snapshotId, path, publicFilesUrl) {
  const [state, setState] = useState({ status: "idle" });
  const load = useCallback(async () => {
    if (!path) return;
    setState({ status: "loading" });
    const answer = publicFilesUrl ? await publicFetch(`${publicFilesUrl}?path=${encodeURIComponent(path)}`) : await apiFetch(`/api/snapshots/${snapshotId}/file?path=${encodeURIComponent(path)}`);
    if (!answer.ok) setState({ status: "error", message: answer.data?.error ?? "The file couldn't be loaded." });
    else setState({ status: "ready", content: answer.data.content });
  }, [snapshotId, path, publicFilesUrl]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

// An imported image. It is fetched with the session token (so it is never reachable by a bare
// link) and shown from a temporary in-memory address that is released when the file changes.
function ImageViewer({ snapshotId, file }) {
  const [state, setState] = useState({ status: "loading" });
  const [size, setSize] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    let url = null;
    setState({ status: "loading" });
    setSize(null);
    apiFetchBlob(`/api/snapshots/${snapshotId}/image?path=${encodeURIComponent(file.path)}`).then((answer) => {
      if (stale) return;
      if (!answer.ok) {
        setState({ status: "error", message: answer.error });
        return;
      }
      url = URL.createObjectURL(answer.blob);
      setState({ status: "ready", url });
    });
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [snapshotId, file.path, attempt]);

  return (
    <section className="repo-code" aria-label={`Image ${file.path}`}>
      <header className="repo-code__head">
        <h3>{file.path}</h3>
        <p>
          Image, {formatSize(file.size_bytes)}
          {size ? `, ${size.width} by ${size.height} pixels` : ""}
        </p>
      </header>
      {state.status === "loading" ? <p role="status">Loading the image…</p> : null}
      {state.status === "error" ? (
        <div role="alert">
          <p>{state.message}</p>
          <button type="button" className="auth-button auth-button--ghost acct-submit" onClick={() => setAttempt((current) => current + 1)}>
            Try again
          </button>
        </div>
      ) : null}
      {state.status === "ready" ? (
        <div className="repo-image">
          <img src={state.url} alt={`Image from the repository: ${file.path}`} onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
        </div>
      ) : null}
    </section>
  );
}

export function CodeViewer({ snapshotId, file, range, publicFilesUrl = null }) {
  const text = useFileText(snapshotId, file.path, publicFilesUrl);
  const activeRef = useRef(null);
  // Depend on the values, not on the `text` object: useFileText returns a new object on every
  // render, and depending on it made the effects below run on every render without end.
  const content = text.status === "ready" ? text.content : null;
  const lines = useMemo(() => (content === null ? [] : content.split("\n")), [content]);
  const shown = lines.slice(0, MAX_LINES);

  // Colors arrive a moment after the plain text, which is shown first. If coloring fails
  // or the language isn't one we color, the plain text stays.
  const [colored, setColored] = useState(null);
  useEffect(() => {
    setColored(null);
    if (content === null) return undefined;
    let stale = false;
    highlightLines(content, file.language)
      .then((result) => {
        if (!stale && result && result.length === content.split("\n").length) setColored(result);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [content, file.language]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "center" });
  }, [range?.start, range?.end, text.status, file.path]);

  return (
    <section className="repo-code" aria-label={`Code of ${file.path}`}>
      <header className="repo-code__head">
        <h3>{file.path}</h3>
        <p>
          {LEVEL_LABELS[file.support_level]} level{file.language ? `, ${file.language}` : ""}, {file.line_count.toLocaleString("en-US")} lines
        </p>
        <p className="acct-note">{LEVEL_HELP[file.support_level]}</p>
      </header>
      {text.status === "loading" ? <p role="status">Loading the file…</p> : null}
      {text.status === "error" ? (
        <div role="alert">
          <p>{text.message}</p>
          <button type="button" className="auth-button auth-button--ghost acct-submit" onClick={text.reload}>
            Try again
          </button>
        </div>
      ) : null}
      {text.status === "ready" ? (
        <div className="code-scroll" tabIndex={0} role="region" aria-label="File contents, read only">
          {shown.map((line, index) => {
            const number = index + 1;
            const active = range && number >= range.start && number <= range.end;
            return (
              <div key={number} className="code-line" data-active={active ? "true" : undefined} ref={active && number === range.start ? activeRef : undefined}>
                <span className="code-line__n" aria-hidden="true">
                  {number}
                </span>
                {colored ? (
                  <span className="code-line__t" dangerouslySetInnerHTML={{ __html: colored[index] || " " }} />
                ) : (
                  <span className="code-line__t">{line || " "}</span>
                )}
              </div>
            );
          })}
          {lines.length > MAX_LINES ? <p className="acct-note">Showing the first {MAX_LINES.toLocaleString("en-US")} of {lines.length.toLocaleString("en-US")} lines.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

export function useFileSymbols(fileId, enabled) {
  const [state, setState] = useState({ status: "idle", symbols: [] });
  useEffect(() => {
    if (!enabled) {
      setState({ status: "idle", symbols: [] });
      return undefined;
    }
    let stale = false;
    setState({ status: "loading", symbols: [] });
    backend
      .from("symbols")
      .select("id,name,qualified_name,kind,start_line,end_line,parent_id")
      .eq("file_id", fileId)
      .order("start_line")
      .limit(1000)
      .then(({ data, error }) => {
        if (!stale) setState(error ? { status: "error", symbols: [] } : { status: "ready", symbols: data });
      });
    return () => {
      stale = true;
    };
  }, [fileId, enabled]);
  return state;
}

function useSymbolLinks(symbolId) {
  const [state, setState] = useState({ status: "idle", outgoing: [], incoming: [] });
  useEffect(() => {
    if (!symbolId) {
      setState({ status: "idle", outgoing: [], incoming: [] });
      return undefined;
    }
    let stale = false;
    setState({ status: "loading", outgoing: [], incoming: [] });
    const columns = "kind,line,confidence,other:symbols!%S(id,qualified_name,start_line,file_id)";
    Promise.all([
      backend.from("symbol_edges").select(columns.replace("%S", "to_symbol_id")).eq("from_symbol_id", symbolId).limit(200),
      backend.from("symbol_edges").select(columns.replace("%S", "from_symbol_id")).eq("to_symbol_id", symbolId).limit(200),
    ]).then(([outgoing, incoming]) => {
      if (stale) return;
      if (outgoing.error || incoming.error) setState({ status: "error", outgoing: [], incoming: [] });
      else setState({ status: "ready", outgoing: outgoing.data, incoming: incoming.data });
    });
    return () => {
      stale = true;
    };
  }, [symbolId]);
  return state;
}

function LinkList({ title, rows, verb, fileById, onOpen }) {
  if (!rows.length) return null;
  return (
    <div className="repo-links__group">
      <h4>{title}</h4>
      <ul>
        {rows.map((row, index) => {
          const file = fileById.get(row.other.file_id);
          return (
            <li key={`${row.other.id}-${row.kind}-${index}`}>
              <button type="button" onClick={() => file && onOpen(file.path, row.other.id, row.other.start_line)}>
                {row.other.qualified_name}
              </button>
              <span>
                {verb(row.kind)}
                {row.line ? `, line ${row.line}` : ""}
                {row.confidence === "low" ? ", matched by name (lower confidence)" : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SymbolPanel({ file, symbols, selectedId, onSelect, fileById, onOpen }) {
  const links = useSymbolLinks(selectedId);
  const selected = symbols.symbols.find((symbol) => symbol.id === selectedId);
  return (
    <section className="repo-symbols" aria-label={`Symbols in ${file.path}`}>
      <h3>Symbols in this file</h3>
      {symbols.status === "loading" ? <p role="status">Loading symbols…</p> : null}
      {symbols.status === "error" ? <p role="alert">The symbols didn't load. Reload the page to try again.</p> : null}
      {symbols.status === "ready" && symbols.symbols.length === 0 ? <p className="acct-note">No definitions were found in this file.</p> : null}
      <ul className="repo-symbols__list">
        {symbols.symbols.map((symbol) => (
          <li key={symbol.id}>
            <button type="button" onClick={() => onSelect(symbol)} aria-current={symbol.id === selectedId ? "true" : undefined}>
              <span>{symbol.qualified_name}</span>
              <span className="repo-symbols__meta">
                {symbol.kind}, lines {symbol.start_line} to {symbol.end_line}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {selected ? (
        <div className="repo-links" aria-live="polite">
          <h3>Links for {selected.name}</h3>
          {links.status === "loading" ? <p role="status">Loading links…</p> : null}
          {links.status === "error" ? <p role="alert">The links didn't load.</p> : null}
          {links.status === "ready" && !links.outgoing.length && !links.incoming.length ? (
            <p className="acct-note">No links were found for this symbol. Python links are stored only when the code proves them. For other languages, links are matched by name, and a name shared by more than three definitions is left unlinked.</p>
          ) : null}
          {links.status === "ready" ? (
            <>
              <LinkList title="Uses" rows={links.outgoing} verb={(kind) => (kind === "call" ? "called" : "imported")} fileById={fileById} onOpen={onOpen} />
              <LinkList title="Used by" rows={links.incoming} verb={(kind) => (kind === "call" ? "calls it" : "imports it")} fileById={fileById} onOpen={onOpen} />
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function RepositoryView({ id }) {
  const repo = useRepository(id);
  const [selection, setSelection] = useState({ path: null, symbolId: null });

  const files = repo.files ?? [];
  const fileById = useMemo(() => new Map(files.map((file) => [file.id, file])), [files]);
  const fileByPath = useMemo(() => new Map(files.map((file) => [file.path, file])), [files]);
  const file = selection.path ? fileByPath.get(selection.path) : null;
  const symbols = useFileSymbols(file?.id, Boolean(file) && file.support_level !== "file");
  const selectedSymbol = symbols.symbols.find((symbol) => symbol.id === selection.symbolId);

  if (repo.status === "loading") return <p className="acct-notice" role="status">Loading the repository…</p>;
  if (repo.status === "missing") {
    return (
      <div className="acct-notice" role="alert">
        <p>That repository wasn't found. It may belong to another account.</p>
        <Link to="/dashboard">Back to the dashboard</Link>
      </div>
    );
  }
  if (repo.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>The repository didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={repo.reload}>
          Try again
        </button>
      </div>
    );
  }
  const { repository } = repo;
  const name = `${repository.github_owner}/${repository.github_name}`;
  if (repo.status === "empty") {
    return (
      <div className="acct-notice">
        <p>{name} has no finished import yet.</p>
        <Link to="/dashboard">Back to the dashboard to start one</Link>
      </div>
    );
  }

  const { snapshot } = repo;
  const skipped = Array.isArray(snapshot.skipped) ? snapshot.skipped : [];

  return (
    <div className="repo">
      <header className="repo__head">
        <h2>{name}</h2>
        <p>
          Commit <code>{snapshot.commit_sha.slice(0, 7)}</code>
          {repository.default_branch ? ` on ${repository.default_branch}` : ""}, imported {formatDate(snapshot.completed_at)}.{" "}
          <a href={`https://github.com/${name}/tree/${snapshot.commit_sha}`} target="_blank" rel="noreferrer">
            View this commit on GitHub
          </a>
        </p>
        {skipped.length ? (
          <details className="repo__skipped">
            <summary>{skipped.length === 1 ? "1 file was skipped" : `${skipped.length.toLocaleString("en-US")} files were skipped`}</summary>
            <ul>
              {skipped.map((item) => (
                <li key={`${item.path}-${item.reason}`}>
                  <code>{item.path}</code> <span>{item.reason}</span>
                </li>
              ))}
            </ul>
            <p className="acct-note">Binary files, vendored folders, lock files and files over 1 MB are not imported.</p>
          </details>
        ) : null}
      </header>

      <AgentPanel repositoryId={repository.id} />

      <div className="repo__layout">
        <FileList files={files} selectedPath={selection.path} onSelect={(path) => setSelection({ path, symbolId: null })} />
        <div className="repo__main">
          {!file ? (
            <p className="acct-notice">Choose a file to read it. Python files also list their functions, classes and methods.</p>
          ) : file.language === "image" ? (
            <ImageViewer snapshotId={snapshot.id} file={file} />
          ) : (
            <>
              {file.support_level !== "file" ? (
                <SymbolPanel
                  file={file}
                  symbols={symbols}
                  selectedId={selection.symbolId}
                  onSelect={(symbol) => setSelection((current) => ({ ...current, symbolId: symbol.id }))}
                  fileById={fileById}
                  onOpen={(path, symbolId) => setSelection({ path, symbolId })}
                />
              ) : null}
              <CodeViewer snapshotId={snapshot.id} file={file} range={selectedSymbol ? { start: selectedSymbol.start_line, end: selectedSymbol.end_line } : null} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function RepositoryPage() {
  const { id } = useParams();
  return <AccountLayout title="Repository">{() => <RepositoryView id={id} />}</AccountLayout>;
}
