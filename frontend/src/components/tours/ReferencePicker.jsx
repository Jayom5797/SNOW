import { useId, useMemo, useState } from "react";
import { checkRange } from "../../lib/diagram.js";
import { CodeViewer, useFileSymbols } from "../../pages/RepositoryPage.jsx";

const MAX_SHOWN = 50;

// Lets the creator point a node at code: choose a file, then either a symbol (its lines are
// filled in) or a range of lines typed by hand. The range is checked against the file's
// length before it can be added, and the chosen lines are shown highlighted.
export default function ReferencePicker({ snapshotId, files, nodeLabel, onAdd, onCancel }) {
  const id = useId();
  const [filter, setFilter] = useState("");
  const [file, setFile] = useState(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [symbol, setSymbol] = useState(null);
  const [message, setMessage] = useState("");

  const matches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? files.filter((candidate) => candidate.path.toLowerCase().includes(needle)) : files;
  }, [files, filter]);

  const symbols = useFileSymbols(file?.id, Boolean(file) && file.support_level !== "file");
  const first = Number.parseInt(start, 10);
  const last = Number.parseInt(end, 10);
  const problem = file && (start !== "" || end !== "") ? checkRange(file, first, last) : null;
  const ready = file && start !== "" && end !== "" && !problem;

  function chooseFile(next) {
    setFile(next);
    setStart("");
    setEnd("");
    setSymbol(null);
    setMessage("");
  }

  function chooseSymbol(item) {
    setSymbol(item.qualified_name);
    setStart(String(item.start_line));
    setEnd(String(item.end_line));
    setMessage("");
  }

  function submit(event) {
    event.preventDefault();
    if (!ready) {
      setMessage(problem ?? "Choose a file and the lines to point at.");
      return;
    }
    const result = onAdd({ path: file.path, start_line: first, end_line: last, ...(symbol ? { symbol } : {}) });
    if (!result.ok) setMessage(result.reason);
  }

  return (
    <section className="picker" aria-label={`Add a code reference to ${nodeLabel}`}>
      <h3>Point "{nodeLabel}" at code</h3>
      <div className="auth-field">
        <label htmlFor={`${id}-filter`}>Find a file</label>
        <input id={`${id}-filter`} type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Part of a file name" autoComplete="off" spellCheck={false} />
      </div>
      <p className="acct-note" role="status">
        {matches.length === 0 ? "No file matches that." : `${matches.length.toLocaleString("en-US")} ${matches.length === 1 ? "file" : "files"}${matches.length > MAX_SHOWN ? `, showing the first ${MAX_SHOWN}` : ""}`}
      </p>
      <ul className="picker__files">
        {matches.slice(0, MAX_SHOWN).map((candidate) => (
          <li key={candidate.id}>
            <button type="button" onClick={() => chooseFile(candidate)} aria-current={candidate.path === file?.path ? "true" : undefined}>
              {candidate.path}
            </button>
          </li>
        ))}
      </ul>

      {file ? (
        <form className="picker__range" onSubmit={submit} noValidate>
          <p>
            <strong>{file.path}</strong>, {file.line_count.toLocaleString("en-US")} lines
          </p>
          {file.support_level !== "file" ? (
            <div>
              <h4>Symbols in this file</h4>
              {symbols.status === "loading" ? <p role="status">Loading symbols...</p> : null}
              {symbols.status === "error" ? <p role="alert">The symbols couldn't be loaded. You can still type a range of lines.</p> : null}
              {symbols.status === "ready" && symbols.symbols.length === 0 ? <p className="acct-note">No symbols were found in this file. Type a range of lines instead.</p> : null}
              {symbols.status === "ready" && symbols.symbols.length > 0 ? (
                <ul className="picker__symbols">
                  {symbols.symbols.map((item) => (
                    <li key={item.id}>
                      <button type="button" onClick={() => chooseSymbol(item)} aria-current={item.qualified_name === symbol ? "true" : undefined}>
                        <span>{item.qualified_name}</span>
                        <span className="picker__kind">
                          {item.kind}, lines {item.start_line} to {item.end_line}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          <div className="picker__lines">
            <div className="auth-field">
              <label htmlFor={`${id}-start`}>First line</label>
              <input id={`${id}-start`} type="number" inputMode="numeric" min="1" value={start} onChange={(event) => { setStart(event.target.value); setSymbol(null); setMessage(""); }} />
            </div>
            <div className="auth-field">
              <label htmlFor={`${id}-end`}>Last line</label>
              <input id={`${id}-end`} type="number" inputMode="numeric" min="1" value={end} onChange={(event) => { setEnd(event.target.value); setSymbol(null); setMessage(""); }} />
            </div>
          </div>
          {problem || message ? (
            <p className="auth-message auth-message--error" role="alert">
              {problem || message}
            </p>
          ) : null}
          <div className="picker__actions">
            <button type="submit" className="auth-button auth-button--primary" disabled={!ready}>
              Add this reference
            </button>
            <button type="button" className="auth-button auth-button--ghost" onClick={onCancel}>
              Cancel
            </button>
          </div>
          <CodeViewer snapshotId={snapshotId} file={file} range={ready ? { start: first, end: last } : undefined} />
        </form>
      ) : (
        <div className="picker__actions">
          <p className="acct-note">Choose a file to see its code.</p>
          <button type="button" className="auth-button auth-button--ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
