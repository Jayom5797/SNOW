import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { TYPES, TYPE_LABELS, TYPE_SINGULAR, ago, buildFolders, buildItems, buildTags, countByType, filterItems, recent, writeScope } from "../../lib/library.js";

// The Library, drawn like the other signed-in pages: a panel with the filters, the four kinds as cards, and a list of what changed lately in the
// same row style as the Tours page. It only draws what it is given and reports the scope the person picks through `onScope`; the page
// (LibraryPage) owns the data and the address bar.
const ROWS_SHOWN = 12;

function Icon({ children }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}
const KIND_ICONS = {
  tour: <Icon><rect x="3" y="5" width="18" height="5" rx="1.5" /><rect x="3" y="14" width="18" height="5" rx="1.5" /></Icon>,
  diagram: <Icon><rect x="3" y="3" width="7" height="6" rx="1.5" /><rect x="14" y="15" width="7" height="6" rx="1.5" /><path d="M10 6h4v12" /></Icon>,
  picture: <Icon><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></Icon>,
  recording: <Icon><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></Icon>,
};

export default function LibraryView({ data, scope, onScope }) {
  const searchId = useId();
  const repositoryId = useId();
  const [limit, setLimit] = useState(ROWS_SHOWN);
  // Pages opened from here send the person back to this very view (same repository, kind, tag and search).
  const query = writeScope(scope);
  const here = query ? `/library?${query}` : "/library";
  const items = useMemo(() => buildItems(data, here), [data, here]);
  const folders = useMemo(() => buildFolders(data.repositories, items), [data.repositories, items]);
  const tags = useMemo(() => buildTags(items), [items]);
  const inScope = useMemo(() => filterItems(items, { repositoryId: scope.repositoryId, tag: scope.tag, query: scope.query }), [items, scope.repositoryId, scope.tag, scope.query]);
  const counts = countByType(inScope);
  const shown = useMemo(() => recent(filterItems(inScope, { type: scope.type }), limit), [inScope, scope.type, limit]);
  const total = scope.type ? counts[scope.type] : counts.total;
  const narrowed = Boolean(scope.query || scope.tag || scope.repositoryId || scope.type);
  const set = (patch) => {
    setLimit(ROWS_SHOWN);
    onScope({ ...scope, ...patch });
  };
  const empty = data.repositories.length === 0 && items.length === 0;

  if (data.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>Your library could not be loaded. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={data.reload}>Try again</button>
      </div>
    );
  }
  if (data.status === "loading" && items.length === 0) {
    return <p className="acct-notice" role="status">Loading your library…</p>;
  }
  if (empty) {
    return (
      <section className="home-section" aria-labelledby="lib-empty">
        <header className="acct-panel__head">
          <h2 id="lib-empty">Nothing here yet</h2>
        </header>
        <div className="acct-empty">
          <p>Your tours, diagrams, pictures and recordings are listed here once you import a repository and make something from it.</p>
          <p><Link to="/dashboard">Import a repository on the dashboard</Link>.</p>
        </div>
      </section>
    );
  }

  return (
    <div className="acct-sections acct-sections--wide">
      <section className="acct-panel" aria-labelledby="lib-find">
        <header className="acct-panel__head">
          <h2 id="lib-find">Find something</h2>
          <span className="acct-panel__count">{counts.total} {narrowed ? (counts.total === 1 ? "match" : "matches") : counts.total === 1 ? "item" : "items"}</span>
        </header>
        <div className="lib-filters">
          <div className="auth-field">
            <label htmlFor={searchId}>Search</label>
            <input id={searchId} type="search" value={scope.query} placeholder="A name, a repository or a tag" autoComplete="off" maxLength={80} onChange={(event) => set({ query: event.target.value })} />
          </div>
          <div className="auth-field">
            <label htmlFor={repositoryId}>Repository</label>
            <select id={repositoryId} value={scope.repositoryId ?? ""} onChange={(event) => set({ repositoryId: event.target.value || null })}>
              <option value="">All repositories ({items.length})</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name} ({folder.counts.total})
                </option>
              ))}
            </select>
          </div>
        </div>
        {tags.length > 0 ? (
          <div className="lib-tags" role="group" aria-label="Tags">
            <span className="lib-tags__label" aria-hidden="true">Tags</span>
            {tags.map((entry) => (
              <button key={entry.tag} type="button" className="lib-chip" aria-pressed={scope.tag === entry.tag} onClick={() => set({ tag: scope.tag === entry.tag ? null : entry.tag })}>
                {entry.tag}
                <span className="lib-chip__count">{entry.count}</span>
              </button>
            ))}
          </div>
        ) : null}
        {narrowed ? (
          <p className="lib-clear">
            <button type="button" className="acct-textbutton" onClick={() => set({ repositoryId: null, type: null, tag: null, query: "" })}>Clear the filters</button>
          </p>
        ) : null}
      </section>

      <section className="home-section" aria-labelledby="lib-kinds">
        <header className="acct-panel__head">
          <h2 id="lib-kinds">Kinds</h2>
        </header>
        <ul className="lib-kinds">
          {TYPES.map((type) => (
            <li key={type}>
              <button type="button" className="lib-kind" aria-pressed={scope.type === type} disabled={counts[type] === 0 && scope.type !== type} onClick={() => set({ type: scope.type === type ? null : type })}>
                <span className="lib-kind__icon" aria-hidden="true">{KIND_ICONS[type]}</span>
                <span className="lib-kind__name">{TYPE_LABELS[type]}</span>
                <span className="lib-kind__count">{counts[type] === 1 ? "1 item" : `${counts[type]} items`}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="acct-panel" aria-labelledby="lib-recent">
        <header className="acct-panel__head">
          <h2 id="lib-recent">{scope.type ? `${TYPE_LABELS[scope.type]}, newest first` : "Recently updated"}</h2>
          <span className="acct-panel__count">{total === 1 ? "1 item" : `${total} items`}</span>
        </header>
        {shown.length === 0 ? (
          <div className="acct-empty" role="status">
            <p>{narrowed ? "Nothing matches these filters." : "Nothing to show yet."}</p>
            {narrowed ? <p><button type="button" className="acct-textbutton" onClick={() => set({ repositoryId: null, type: null, tag: null, query: "" })}>Show everything</button></p> : null}
          </div>
        ) : (
          <ul className="tour-list">
            {shown.map((item) => (
              <li key={`${item.type}-${item.id}`} className="tour-row" data-type={item.type}>
                <div className="tour-row__main">
                  {item.href ? <Link to={item.href}>{item.name}</Link> : <span className="lib-plain">{item.name}</span>}
                  <span>
                    {TYPE_SINGULAR[item.type]}, {item.repository ?? "no repository"}, {item.detail}
                  </span>
                </div>
                <time className="lib-when" dateTime={item.updatedAt ?? undefined}>{ago(item.updatedAt)}</time>
              </li>
            ))}
          </ul>
        )}
        {total > shown.length ? (
          <p className="lib-more" role="status">
            Showing {shown.length} of {total}.{" "}
            <button type="button" className="acct-textbutton" onClick={() => setLimit((value) => value + ROWS_SHOWN * 2)}>Show more</button>
          </p>
        ) : null}
        {data.truncated ? <p className="lib-more">The newest of each kind are listed; older ones are not shown here.</p> : null}
      </section>
    </div>
  );
}
