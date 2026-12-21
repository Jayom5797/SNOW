import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ACCOUNT_LINKS, APP_LINKS } from "../../lib/appNav.js";
import { displayName, initialOf } from "../../lib/account.js";
import { TYPES, TYPE_LABELS, TYPE_SINGULAR, ago, buildFolders, buildItems, buildTags, countByType, filterItems, recent, writeScope } from "../../lib/library.js";

// The Library as a workspace: an icon rail, a sidebar with the repositories as folders (or the tags in use), the kinds of item as cards,
// and a table of what changed lately. It only draws what it is given and reports the scope the person picks through `onScope`.
// The page (LibraryPage) owns the data and the address bar; the browser test mounts this with sample rows.
const ROWS_SHOWN = 12;

function Icon({ children }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}
const ICONS = {
  home: <Icon><path d="M4 11l8-7 8 7" /><path d="M6 10v9h12v-9" /></Icon>,
  library: <Icon><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></Icon>,
  video: <Icon><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4.5-2.5z" /></Icon>,
  tour: <Icon><rect x="3" y="5" width="18" height="5" rx="1.5" /><rect x="3" y="14" width="18" height="5" rx="1.5" /></Icon>,
  diagram: <Icon><rect x="3" y="3" width="7" height="6" rx="1.5" /><rect x="14" y="15" width="7" height="6" rx="1.5" /><path d="M10 6h4v12" /></Icon>,
  picture: <Icon><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></Icon>,
  recording: <Icon><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></Icon>,
  search: <Icon><circle cx="11" cy="11" r="6" /><path d="M20 20l-4-4" /></Icon>,
  folder: <Icon><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></Icon>,
  tag: <Icon><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.2" /></Icon>,
};

// The signed-in person's account menu in the rail: the same links as the account menu of the other pages, and Sign out.
function RailAccount({ user, onSignOut }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const name = user ? displayName(user) : "Account";
  return (
    <div className="lib-account" ref={root} onBlur={(event) => { if (open && !root.current?.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={button} type="button" className="lib-rail__item" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen((value) => !value)}>
        <span className="lib-initial" aria-hidden="true">{user ? initialOf(user) : "?"}</span>
        <span>Account</span>
        <span className="lib-sr">menu</span>
      </button>
      {open ? (
        <div className="lib-account__panel" id={menuId}>
          <p className="lib-account__who">
            <strong>{name}</strong>
            {user?.email && user.email !== name ? <span>{user.email}</span> : null}
          </p>
          {ACCOUNT_LINKS.map((link) => (
            <Link key={link.to} to={link.to}>{link.label}</Link>
          ))}
          {onSignOut ? <button type="button" onClick={onSignOut}>Sign out</button> : null}
        </div>
      ) : null}
    </div>
  );
}

export default function LibraryView({ data, scope, onScope, user = null, onSignOut = null }) {
  const searchId = useId();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(ROWS_SHOWN);
  // Pages opened from here send the person back to this very view (same folder, kind, tag and search).
  const query = writeScope(scope);
  const here = query ? `/library?${query}` : "/library";
  const items = useMemo(() => buildItems(data, here), [data, here]);
  const folders = useMemo(() => buildFolders(data.repositories, items), [data.repositories, items]);
  const tags = useMemo(() => buildTags(items), [items]);
  const inFolder = useMemo(() => filterItems(items, { repositoryId: scope.repositoryId, tag: scope.tag, query: scope.query }), [items, scope.repositoryId, scope.tag, scope.query]);
  const counts = countByType(inFolder);
  const shown = useMemo(() => recent(filterItems(inFolder, { type: scope.type }), limit), [inFolder, scope.type, limit]);
  const total = scope.type ? counts[scope.type] : counts.total;
  const folder = folders.find((entry) => entry.id === scope.repositoryId) ?? null;
  const scopeName = folder ? folder.name : scope.tag ? `Tag: ${scope.tag}` : "All repositories";
  const set = (patch) => {
    setLimit(ROWS_SHOWN);
    onScope({ ...scope, ...patch });
  };
  const empty = data.repositories.length === 0 && items.length === 0;

  return (
    <div className="lib-app">
      <nav className="lib-rail" aria-label="Sections">
        <Link to="/" className="lib-rail__mark" aria-label="SNOW home">
          <img src="/brand/snow-logo-mark.png" alt="" width="28" height="28" />
        </Link>
        {APP_LINKS.map((entry) => (
          <Link key={entry.to} to={entry.to} className="lib-rail__item" aria-current={entry.to === "/library" ? "page" : undefined}>
            {ICONS[entry.icon]}
            <span>{entry.short}</span>
          </Link>
        ))}
        <RailAccount user={user} onSignOut={onSignOut} />
      </nav>

      <aside className="lib-side" aria-label="Folders and tags" data-open={open}>
        <div className="lib-side__top">
          <h1 className="lib-side__title">Library</h1>
          <button type="button" className="lib-side__toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            {open ? "Hide folders" : `Folders: ${scopeName}`}
          </button>
        </div>
        <div className="lib-side__body">
          <div className="lib-search">
            {ICONS.search}
            <label htmlFor={searchId} className="lib-sr">Search the library</label>
            <input id={searchId} type="search" value={scope.query} placeholder="Search" autoComplete="off" maxLength={80} onChange={(event) => set({ query: event.target.value })} />
          </div>
          <div className="lib-tabs" role="tablist" aria-label="Group by">
            <button type="button" role="tab" aria-selected={scope.view === "folders"} onClick={() => set({ view: "folders" })}>Folders</button>
            <button type="button" role="tab" aria-selected={scope.view === "tags"} onClick={() => set({ view: "tags" })}>Tags</button>
          </div>

          {scope.view === "folders" ? (
            <ul className="lib-tree" aria-label="Repositories">
              <li>
                <button type="button" className="lib-tree__row" aria-current={!scope.repositoryId && !scope.type ? "true" : undefined} onClick={() => set({ repositoryId: null, type: null, tag: null })}>
                  {ICONS.folder}
                  <span className="lib-tree__name">Everything</span>
                  <span className="lib-count">{countByType(items).total}</span>
                </button>
              </li>
              {folders.map((entry) => (
                <li key={entry.id}>
                  <button type="button" className="lib-tree__row" aria-current={scope.repositoryId === entry.id && !scope.type ? "true" : undefined} aria-expanded={scope.repositoryId === entry.id} onClick={() => set({ repositoryId: entry.id, type: null, tag: null })}>
                    {ICONS.folder}
                    <span className="lib-tree__name">{entry.name}</span>
                    <span className="lib-count">{entry.counts.total}</span>
                  </button>
                  {scope.repositoryId === entry.id ? (
                    <ul className="lib-tree__children">
                      {TYPES.map((type) => (
                        <li key={type}>
                          <button type="button" className="lib-tree__row lib-tree__row--child" aria-current={scope.type === type ? "true" : undefined} disabled={entry.counts[type] === 0} onClick={() => set({ type: scope.type === type ? null : type })}>
                            {ICONS[type]}
                            <span className="lib-tree__name">{TYPE_LABELS[type]}</span>
                            <span className="lib-count">{entry.counts[type]}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
              {folders.length === 0 ? <li className="lib-note">No repositories yet.</li> : null}
            </ul>
          ) : (
            <ul className="lib-tree" aria-label="Tags">
              {tags.map((entry) => (
                <li key={entry.tag}>
                  <button type="button" className="lib-tree__row" aria-current={scope.tag === entry.tag ? "true" : undefined} onClick={() => set({ tag: scope.tag === entry.tag ? null : entry.tag, repositoryId: null, type: null })}>
                    {ICONS.tag}
                    <span className="lib-tree__name">{entry.tag}</span>
                    <span className="lib-count">{entry.count}</span>
                  </button>
                </li>
              ))}
              {tags.length === 0 ? <li className="lib-note">Tags appear when you have tours, diagrams or recordings.</li> : null}
            </ul>
          )}
        </div>
      </aside>

      <main id="main" tabIndex={-1} className="lib-main">
        <header className="lib-head">
          <h2>{scopeName}</h2>
          <div className="lib-head__actions">
            <Link to="/tours" className="lib-btn">New tour</Link>
            <Link to={scope.repositoryId ? `/make?repository=${scope.repositoryId}` : "/make"} className="lib-btn lib-btn--primary">Make a video</Link>
          </div>
        </header>

        {data.status === "error" ? (
          <div className="lib-banner" role="alert">
            <span>Your library could not be loaded. Check your connection and try again.</span>
            <button type="button" className="lib-btn" onClick={data.reload}>Try again</button>
          </div>
        ) : null}

        {data.status === "loading" && items.length === 0 ? <p className="lib-note" role="status">Loading your library…</p> : null}

        {empty && data.status === "ready" ? (
          <section className="lib-empty">
            <h3>Nothing here yet</h3>
            <p>Your tours, diagrams, pictures and recordings are listed here once you import a repository and make something from it.</p>
            <Link to="/dashboard" className="lib-btn lib-btn--primary">Import a repository</Link>
          </section>
        ) : null}

        {!empty && data.status !== "loading" ? (
          <>
            <section aria-labelledby="lib-kinds">
              <h3 id="lib-kinds" className="lib-h">Kinds</h3>
              <ul className="lib-cards">
                {TYPES.map((type) => (
                  <li key={type}>
                    <button type="button" className="lib-card" aria-pressed={scope.type === type} disabled={counts[type] === 0 && scope.type !== type} onClick={() => set({ type: scope.type === type ? null : type })}>
                      <span className="lib-card__art" data-type={type}>{ICONS[type]}</span>
                      <span className="lib-card__name">{TYPE_LABELS[type]}</span>
                      <span className="lib-card__count">{counts[type] === 1 ? "1 item" : `${counts[type]} items`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="lib-recent">
              <h3 id="lib-recent" className="lib-h">{scope.type ? `${TYPE_LABELS[scope.type]}, newest first` : "Recently updated"}</h3>
              {shown.length === 0 ? (
                <p className="lib-note" role="status">
                  {scope.query || scope.tag || scope.repositoryId || scope.type ? "Nothing matches. Clear the search or pick another folder." : "Nothing to show yet."}
                  {" "}
                  {scope.query || scope.tag || scope.type ? <button type="button" className="lib-link" onClick={() => set({ query: "", tag: null, type: null })}>Show everything in this folder</button> : null}
                </p>
              ) : (
                <div className="lib-table-wrap">
                  <table className="lib-table">
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col">Kind</th>
                        <th scope="col">Repository</th>
                        <th scope="col">Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((item) => (
                        <tr key={`${item.type}-${item.id}`}>
                          <th scope="row">
                            <span className="lib-item" data-type={item.type}>
                              {ICONS[item.type]}
                              {item.href ? <Link to={item.href}>{item.name}</Link> : <span>{item.name}</span>}
                            </span>
                            <span className="lib-detail">{item.detail}</span>
                          </th>
                          <td data-label="Kind">{TYPE_SINGULAR[item.type]}</td>
                          <td data-label="Repository">{item.repository ?? "None"}</td>
                          <td data-label="Updated"><time dateTime={item.updatedAt ?? undefined}>{ago(item.updatedAt)}</time></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="lib-foot" role="status">
                {total > shown.length ? (
                  <>
                    Showing {shown.length} of {total}.{" "}
                    <button type="button" className="lib-link" onClick={() => setLimit((value) => value + ROWS_SHOWN * 2)}>Show more</button>
                  </>
                ) : (
                  `${total} ${total === 1 ? "item" : "items"}`
                )}
                {data.truncated ? " The newest of each kind are listed; older ones are not shown here." : ""}
              </p>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
