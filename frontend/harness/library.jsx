// Development only: mounts the Library's view with sample rows, so a browser test can drive it without the backend.
//   ?state=ready (default) | loading | empty | error
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "../src/styles/living-ui.css";
import "../src/styles/app.css";
import "../src/styles/library.css";
import LibraryView from "../src/components/library/LibraryView.jsx";
import { buildFolders, buildItems, readScope, writeScope } from "../src/lib/library.js";

const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
const R1 = { id: "r-api", github_owner: "acme", github_name: "billing-api" };
const R2 = { id: "r-web", github_owner: "acme", github_name: "web-app" };
const R3 = { id: "r-new", github_owner: "acme", github_name: "fresh-import" };
const repo = (r) => ({ github_owner: r.github_owner, github_name: r.github_name });
const scenes = (n, recorded) => ({ content: { scenes: Array.from({ length: n }, (_, i) => ({ key: `scene-${i + 1}`, ...(i < recorded ? { recording: `rec-${i}` } : {}) })) } });
const SAMPLE = {
  status: "ready",
  truncated: false,
  repositories: [R1, R2, R3],
  tours: [
    { id: "t1", title: "How an upload is billed", visibility: "public", updated_at: ago(0.01), repository_id: "r-api", draft: [scenes(5, 3)] },
    { id: "t2", title: "Web app walk-through", visibility: "private", updated_at: ago(2), repository_id: "r-web", draft: [scenes(0, 0)] },
    { id: "t3", title: "Invoices explained", visibility: "unlisted", updated_at: ago(6), repository_id: "r-api", draft: [scenes(2, 0)] },
  ],
  diagrams: [
    { id: "d1", name: "Invoice pipeline", repository_id: "r-api", updated_at: ago(1), repository: repo(R1), content: { nodes: [{ references: [{ path: "a.py" }] }, { references: [] }, { references: [] }], edges: [{}, {}] } },
    { id: "d2", name: "Empty sketch", repository_id: "r-web", updated_at: ago(40), repository: repo(R2), content: { nodes: [], edges: [] } },
  ],
  media: [
    { id: "m1", kind: "image", status: "ready", size_bytes: 340000, created_at: ago(3), scene_key: "scene-1", tour_id: "t1", tour: { title: "How an upload is billed", repository_id: "r-api" } },
    { id: "m2", kind: "audio", status: "ready", size_bytes: 90000, duration_ms: 65000, created_at: ago(4), scene_key: "scene-2", tour_id: "t1", tour: { title: "How an upload is billed", repository_id: "r-api" } },
    { id: "m3", kind: "video", status: "ready", size_bytes: 3 * 1024 * 1024, duration_ms: 5000, created_at: ago(9), scene_key: "scene-1", tour_id: "t2", tour: { title: "Web app walk-through", repository_id: "r-web" } },
  ],
};
// Many rows for the "Show more" check.
const MANY = { ...SAMPLE, tours: Array.from({ length: 30 }, (_, i) => ({ id: `tt${i}`, title: `Tour number ${i + 1}`, visibility: "private", updated_at: ago(10 + i), repository_id: "r-web", draft: [scenes(1, 0)] })) };

const state = new URLSearchParams(window.location.search).get("state") ?? "ready";
const data = state === "empty" ? { status: "ready", repositories: [], tours: [], diagrams: [], media: [], truncated: false, reload() {} }
  : state === "loading" ? { status: "loading", repositories: [], tours: [], diagrams: [], media: [], truncated: false, reload() {} }
  : state === "error" ? { status: "error", repositories: [], tours: [], diagrams: [], media: [], truncated: false, reload() { window.__reloaded = (window.__reloaded ?? 0) + 1; } }
  : state === "many" ? { ...MANY, reload() {} }
  : state === "truncated" ? { ...SAMPLE, truncated: true, reload() {} }
  : { ...SAMPLE, reload() {} };

function Harness() {
  const folders = useMemo(() => buildFolders(data.repositories, buildItems(data)), []);
  const [scope, setScope] = useState(() => readScope(window.location.search.replace(/^\?/, "").replace(/(^|&)state=[^&]*/, ""), folders));
  window.__scope = scope;
  window.__scopeAddress = writeScope(scope);
  return <LibraryView data={data} scope={scope} onScope={setScope} />;
}
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <Harness />
    </BrowserRouter>
  </StrictMode>,
);
