import { encodeCode } from "../../shared/code-text.js";
// Development only. A small in-memory stand-in for the app's backend client (src/lib/backend.js), with a signed-in person and a few rows, so
// the REAL pages can be drawn and checked in a browser without the backend, Docker or an AWS login. It is swapped in by
// vite.audit.config.js and is not part of the product's build.
const iso = (days) => new Date(Date.now() - days * 86400000).toISOString();
const R = (id, name) => ({ id, github_owner: "acme", github_name: name, default_branch: "main", created_at: iso(30), snapshots: [{ status: "ready" }] });
const repo = (name) => ({ github_owner: "acme", github_name: name });
// A designed scene (task 50) so the audit sees the sandbox frame and the "Ask for a change" form. The code is base64, as the tour format requires.
const DESIGNED = {
  source: encodeCode("export const Scene = () => null;"),
  js: encodeCode('const React = require("react"); const kit = require("../../../src/kit"); exports.Scene = function Scene() { return React.createElement(kit.Screen, { kicker: "Audit" }, React.createElement(kit.Heading, { size: "display" }, "Upload")); };'),
  facts: { title: "Upload", headline: "Upload" },
  model: "audit",
};const scenes = (n, recorded) => ({ content: { schema: 2, scenes: Array.from({ length: n }, (_, i) => ({ key: `scene-${i + 1}`, title: `Scene ${i + 1}`, notes: "", ...(i < recorded ? { recording: `rec-${i}` } : {}) })) } });
// A plan from the director (the "From an idea" page), found by its job id: /describe/dddddddd-dddd-4ddd-8ddd-dddddddddddd
const DESCRIBE_JOB = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const treatmentScene = (title) => ({ seconds: 8, idea: "Five stops along one route with an order token travelling between them, lighting each stop in turn.", narration: "An order leaves the app and reaches your door in about thirty minutes.", facts: { title, stops: ["Customer", "App", "Restaurant"] }, skills: ["snow-assembly-line-diagram", "snow-dataviz"] });
const DATA = {
  jobs: [{ id: DESCRIBE_JOB, status: "succeeded", progress: 100, message: "", error: null, created_at: iso(0) }],
  agent_runs: [{ id: "run-d", job_id: DESCRIBE_JOB, agent: "tour_builder", goal: "Explain how an order travels from the app to the door.", model: "x", status: "succeeded", stop_reason: "finished", step_count: 1, summary: "How it works", error: null, repository_id: "r-work", snapshot_id: "s-work", created_at: iso(0), finished_at: iso(0), repository: { github_owner: "snow", github_name: "prompt-videos" } }],
  agent_steps: [],
  agent_suggestions: [{ id: "sug-d", run_id: "run-d", target: "scene", title: "How it works", status: "pending", created_at: iso(0), proposal: { kind: "treatment", title: "How it works", style: { id: "swiss", chosen_by: "auto", why: "It is about structure." }, scenes: [treatmentScene("From tap to doorstep"), treatmentScene("On time"), treatmentScene("One thing to remember")] } }],
  repositories: [R("r-api", "billing-api"), R("r-web", "web-app")],
  tours: [
    { id: "11111111-1111-4111-8111-111111111111", title: "How an upload is billed", visibility: "public", slug: "abc123def456", updated_at: iso(0.01), repository_id: "r-api", repository: repo("billing-api"), draft: [scenes(5, 3)] },
    { id: "22222222-2222-4222-8222-222222222222", title: "Web app walk-through", visibility: "private", slug: "000111222333", updated_at: iso(2), repository_id: "r-web", repository: repo("web-app"), draft: [scenes(2, 0)] },
  ],
  tour_versions: [{ tour_id: "11111111-1111-4111-8111-111111111111", version: 2 }],
  // The studio reads one draft per tour: a small valid tour with two scenes, one of them a text card.
  tour_drafts: [
    {
      id: "td1",
      tour_id: "11111111-1111-4111-8111-111111111111",
      snapshot_id: "s1",
      revision: 1,
      snapshot: { commit_sha: "2090bf7aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
      content: {
        schema: 2,
        scenes: [
          { key: "scene-1", title: "Upload", notes: "Say what the upload does.", diagram_id: "33333333-3333-4333-8333-333333333333", layers: [{ key: "layer-0", kind: "text", text: "Upload", size: "large", style: "plain", x: 600, y: 1500, w: 8800 }], composition: DESIGNED },
          { key: "scene-2", title: "A card", notes: "", diagram_id: null, duration_ms: 4000, layers: [{ key: "layer-1", kind: "text", text: "Billing", size: "large", style: "plain", x: 600, y: 4000, w: 8800 }] },
        ],
      },
    },
  ],
  diagrams: [
    { id: "33333333-3333-4333-8333-333333333333", name: "Invoice pipeline", repository_id: "r-api", snapshot_id: "s1", updated_at: iso(1), revision: 1, repository: repo("billing-api"), content: { nodes: [{ key: "a", label: "Upload", x: 0, y: 0, references: [] }, { key: "b", label: "Bill", x: 240, y: 0, references: [] }], edges: [{ key: "e1", from: "a", to: "b" }] } },
  ],
  recordings: [{ id: "m2", kind: "image", status: "ready", size_bytes: 340000, created_at: iso(4), scene_key: "scene-1", tour_id: "22222222-2222-4222-8222-222222222222", tour: { title: "Web app walk-through", repository_id: "r-web" } }, { id: "m1", kind: "audio", status: "ready", size_bytes: 90000, duration_ms: 65000, created_at: iso(3), scene_key: "scene-2", tour_id: "11111111-1111-4111-8111-111111111111", tour: { title: "How an upload is billed", repository_id: "r-api" } }],
};
// A stand-in session token, made when the page loads, so no token is written in the file.
const FAKE_TOKEN = globalThis.crypto.randomUUID();
const USER = { id: "user-1", email: "maya@example.com", name: "Maya Rivera", emailVerified: true, createdAt: iso(60) };

// A test can pick a situation by setting localStorage "audit-scenario" before the page loads:
//   "empty"  nobody has anything yet      "error"  every read fails      "many"  35 tours (for "Show more")
//   "full"   a second repository's worth of tags and kinds, so every filter has something to show
const scenario = () => globalThis.localStorage?.getItem("audit-scenario") ?? "";
const MANY = Array.from({ length: 30 }, (_, i) => ({ id: `99999999-9999-4999-8999-${String(i).padStart(12, "0")}`, title: `Tour number ${i + 1}`, visibility: "private", slug: `mmm${i}`, updated_at: iso(10 + i), repository_id: "r-web", repository: repo("web-app"), draft: [scenes(1, 0)] }));
function rowsFor(table) {
  const mode = scenario();
  if (mode === "empty") return [];
  if (mode === "many" && table === "tours") return [...DATA.tours, ...MANY];
  return DATA[table] ?? [];
}
function builder(table) {
  let rows = [...rowsFor(table)];
  const failing = scenario() === "error" && ["tours", "diagrams", "recordings"].includes(table);
  const run = () => (failing ? { data: null, error: { message: "audit: read failed" } } : { data: rows, error: null });
  const api = {
    select: () => api,
    order: () => api,
    limit: () => api,
    range: () => api,
    like: () => api,
    is: () => api,
    not: () => api,
    or: () => api,
    gte: () => api,
    lte: () => api,
    eq: (column, value) => { rows = rows.filter((row) => row[column] === value); return api; },
    in: (column, values) => { rows = rows.filter((row) => values.includes(row[column])); return api; },
    insert: () => api,
    update: () => api,
    upsert: () => api,
    delete: () => api,
    single: () => Promise.resolve(failing ? run() : { data: rows[0] ?? null, error: null }),
    maybeSingle: () => Promise.resolve(failing ? run() : { data: rows[0] ?? null, error: null }),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return api;
}

const PICTURE_ASSET = "5b1f0d6e-0000-4000-8000-0000000000aa";
const kitScene = (words) => encodeCode(`"use strict";
const React = require("react");
const kit = require("../../../src/kit");
const { useCurrentFrame } = require("remotion");
exports.Scene = function Scene(props) {
  const frame = useCurrentFrame();
  return React.createElement(kit.Screen, { kicker: "Public" },
    React.createElement(kit.Stack, { justify: "center" },
      React.createElement(kit.Tag, null, "FRAME " + frame),
      React.createElement(kit.Heading, { size: "display", at: 0 }, ${JSON.stringify(words)}),
      props.images.picture ? React.createElement(kit.Picture, { src: props.images.picture.url, aspect: props.images.picture.aspect, height: 360, at: 0 }) : null));
};`);
const publishedTour = (slug, js) => ({
  slug,
  title: "A designed public tour",
  version: 1,
  published_at: iso(1),
  content: {
    tour: {
      schema: 2,
      scenes: [
        {
          key: "scene-1",
          title: "Designed scene",
          duration_ms: 6000,
          layers: [
            { key: "t1", kind: "text", text: "SIMPLE VERSION", size: "large", style: "plain", x: 1000, y: 3000, w: 8000 },
            { key: "p1", kind: "image", asset: PICTURE_ASSET, alt: "scan", x: 600, y: 5000, w: 3000 },
          ],
          composition: { source: encodeCode("(source)"), js, facts: { title: "Designed scene" }, pictures: { picture: { asset: PICTURE_ASSET, aspect: 1 } } },
        },
        { key: "scene-2", title: "Plain scene", duration_ms: 3000, layers: [{ key: "t2", kind: "text", text: "Plain second scene", size: "large", style: "plain", x: 1000, y: 3000, w: 8000 }] },
      ],
    },
    diagrams: {},
    recordings: { [PICTURE_ASSET]: { kind: "image", mime: "image/png", duration_ms: 0 } },
    transcripts: {},
    annotations: {},
    files: {},
  },
});
const PUBLISHED = {
  aaaaaaaaaaaa: publishedTour("aaaaaaaaaaaa", kitScene("Designed words")),
  bbbbbbbbbbbb: publishedTour("bbbbbbbbbbbb", encodeCode('exports.Scene = function Scene() { throw new Error("broken on purpose"); };')),
  // A published version that has a video file (the dev server answers /api/public/tours/cccccccccccc/video, see vite.audit.config.js).
  cccccccccccc: publishedTour("cccccccccccc", kitScene("Designed words")),
};const ok = (data = null) => Promise.resolve({ data, error: null });
export const backendConfigured = true;
export const backend = {
  from: builder,
  // A published tour for anyone with the link (task 50): one with a designed scene that works, one whose code throws.
  rpc: (name, args) => ok(name === "get_published_tour" ? PUBLISHED[args?.p_slug] ?? null : null),
  auth: {
    getSession: () => ok(globalThis.localStorage?.getItem("audit-signed-out") === "1" ? { session: null } : { session: { user: USER, access_token: FAKE_TOKEN } }),
    signOut: () => ok(),
    signIn: { email: () => ok() },
    signUp: { email: () => ok() },
    listSessions: () => ok([{ id: "s1", token: "t1", userAgent: "Chrome on Windows", createdAt: iso(1), updatedAt: iso(0) }, { id: "s2", token: "t2", userAgent: "Safari on iPhone", createdAt: iso(5), updatedAt: iso(2) }]),
    listAccounts: () => ok([{ providerId: "credential" }]),
    updateUser: () => ok(),
    changePassword: () => ok(),
    revokeOtherSessions: () => ok(),
    requestPasswordReset: () => ok(),
    resetPassword: () => ok(),
    resendVerificationEmail: () => ok(),
  },
};
