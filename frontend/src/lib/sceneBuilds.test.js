import { describe, expect, it } from "vitest";
import { checkScene } from "../../../shared/storyboard.js";
import { validateTour } from "../../../shared/tour-schema.js";
import { placeholderContent } from "./outline.js";
import { BUILD_AT_ONCE, applyBuiltScene, classifyRun, nextToStart, shouldRetryOnce } from "./sceneBuilds.js";

const OUTLINE = {
  title: "NeuroSight",
  look: "lively",
  scenes: [
    { layout: "title", seconds: 4, purpose: "Open with the name of the platform" },
    { layout: "diagram", seconds: 8, purpose: "Show how the models feed one meta learner" },
    { layout: "result", seconds: 6, purpose: "Show one scan with its confidence", picture: { path: "data/glioma.png" } },
    { layout: "end", seconds: 4, purpose: "Close with the name and the line" },
  ],
};
const RUN = { repository_id: "repo-1", snapshot_id: "snap-1" };
const ASSET = "5b1f0d6e-0000-4000-8000-0000000000aa";

// A tiny in-memory stand-in for the backend client: just the calls the code makes.
function fakeBackend({ content, revisionBumps = 0, failDiagram = false } = {}) {
  const state = { draft: { id: "d1", revision: 1, content }, diagrams: [], bumps: revisionBumps, deleted: [] };
  const backend = {
    from(table) {
      if (table === "diagrams") {
        return {
          insert: (row) => ({ select: () => ({ single: async () => (failDiagram ? { error: { message: "boom" } } : (state.diagrams.push({ id: `00000000-0000-4000-8000-00000000000${state.diagrams.length + 1}`, ...row }), { data: { id: state.diagrams.at(-1).id } })) }) }),
          delete: () => ({ in: async (_field, ids) => { state.deleted.push(...ids); state.diagrams = state.diagrams.filter((item) => !ids.includes(item.id)); return {}; } }),
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...state.draft, content: structuredClone(state.draft.content) } }) }) }),
        update: (patch) => ({
          eq: () => ({
            eq: (_field, revision) => ({
              select: () => ({
                maybeSingle: async () => {
                  // Someone else saved first: the revision moves on, and this write finds nothing to update.
                  if (state.bumps > 0) {
                    state.bumps -= 1;
                    state.draft = { ...state.draft, revision: state.draft.revision + 1 };
                    return { data: null };
                  }
                  if (revision !== state.draft.revision) return { data: null };
                  state.draft = { ...state.draft, content: patch.content, revision: revision + 1 };
                  return { data: { revision: revision + 1 } };
                },
              }),
            }),
          }),
        }),
      };
    },
  };
  return { backend, state };
}
const copyOk = async () => ({ ok: true, data: { id: ASSET } });
const copyFails = async () => ({ ok: false, data: { error: "That picture is too big." } });
const apiFetch = (calls, answer = copyOk) => async (path, options) => {
  calls.push({ path, body: options.body });
  return answer();
};
const statement = (extra = {}) => checkScene({ layout: "statement", seconds: 5, lines: ["A classifier answers which class"], narration: "Hello.", ...extra }).scene;

describe("classifyRun", () => {
  const built = { id: "s1", status: "pending", proposal: { kind: "built-scene", scene: { layout: "statement" } } };
  it("is building while the job waits or runs", () => {
    expect(classifyRun({ job: { status: "queued" }, run: null, suggestions: [] }).status).toBe("building");
    expect(classifyRun({ job: { status: "running" }, run: null, suggestions: [] }).status).toBe("building");
    expect(classifyRun({ job: null, run: null, suggestions: [] }).status).toBe("building");
  });
  it("is ready as soon as the scene is there, even before the job has ended", () => {
    const state = classifyRun({ job: { status: "running" }, run: null, suggestions: [built] });
    expect(state).toEqual({ status: "ready", scene: { layout: "statement" } });
  });
  it("is failed, with the reason, when the job ended and left no scene", () => {
    expect(classifyRun({ job: { status: "succeeded" }, run: { error: "The agent kept sending answers that failed the checks, so the run was stopped early." }, suggestions: [] })).toMatchObject({ status: "failed", message: expect.stringMatching(/failed the checks/) });
    expect(classifyRun({ job: { status: "failed", error: "Something went wrong." }, run: null, suggestions: [] })).toMatchObject({ status: "failed", message: "Something went wrong." });
    expect(classifyRun({ job: { status: "cancelled" }, run: null, suggestions: [] }).message).toMatch(/cancelled/);
    expect(classifyRun({ job: { status: "succeeded" }, run: null, suggestions: [] }).message).toMatch(/without building this scene/);
  });
  it("ignores a scene the creator rejected", () => {
    expect(classifyRun({ job: { status: "succeeded" }, run: null, suggestions: [{ ...built, status: "rejected" }] }).status).toBe("failed");
  });
});

describe("nextToStart", () => {
  const states = (...names) => names.map((status) => ({ status }));
  it("starts waiting scenes in order, up to the number that may build at once", () => {
    expect(nextToStart(states("waiting", "waiting", "waiting", "waiting", "waiting"))).toEqual([0, 1, 2]);
    expect(BUILD_AT_ONCE).toBe(3);
  });
  it("leaves room for those already building, and starts nothing when it is full", () => {
    expect(nextToStart(states("building", "waiting", "waiting", "waiting"))).toEqual([1, 2]);
    expect(nextToStart(states("building", "building", "building", "waiting"))).toEqual([]);
    expect(nextToStart(states("ready", "failed", "waiting"))).toEqual([2]);
  });
  it("starts nothing when everything has finished", () => {
    expect(nextToStart(states("ready", "ready"))).toEqual([]);
  });
});

describe("applyBuiltScene", () => {
  it("puts a plain scene in its place and saves the draft", async () => {
    const { backend, state } = fakeBackend({ content: placeholderContent(OUTLINE) });
    const answer = await applyBuiltScene({ tourId: "t1", index: 0, built: statement(), outline: OUTLINE, run: RUN }, { backend, apiFetch: apiFetch([]) });
    expect(answer).toEqual({ ok: true });
    expect(state.draft.content.scenes[0].layers.some((layer) => layer.text === "A classifier answers which class")).toBe(true);
    expect(state.draft.content.scenes[1].layers[0].key).toBe("building");
    expect(validateTour(state.draft.content).errors).toEqual([]);
  });
  it("makes the diagram in the library, points the scene at it and lights its boxes", async () => {
    const { backend, state } = fakeBackend({ content: placeholderContent(OUTLINE) });
    const built = checkScene({ layout: "diagram", seconds: 8, lines: ["Models and a meta learner"], narration: "Three models feed one learner.", diagram: { name: "Ensemble", nodes: [{ id: "eff", label: "EfficientNet" }, { id: "lr", label: "Logistic regression" }], edges: [{ from: "eff", to: "lr" }] } }).scene;
    const answer = await applyBuiltScene({ tourId: "t1", index: 1, built, outline: OUTLINE, run: RUN }, { backend, apiFetch: apiFetch([]) });
    expect(answer.ok).toBe(true);
    expect(state.diagrams).toHaveLength(1);
    expect(state.diagrams[0]).toMatchObject({ repository_id: "repo-1", snapshot_id: "snap-1", name: "Ensemble" });
    const scene = state.draft.content.scenes[1];
    expect(scene.diagram_id).toBe("00000000-0000-4000-8000-000000000001");
    expect(scene.highlights.length).toBeGreaterThan(0);
  });
  it("copies the picture into the tour, and uses its id", async () => {
    const { backend, state } = fakeBackend({ content: placeholderContent(OUTLINE) });
    const calls = [];
    const built = checkScene({ layout: "result", seconds: 6, lines: ["Brain MRI"], narration: "A scan.", picture: { path: "data/glioma.png" }, result: { heading: "Glioma", rows: [{ label: "Confidence", value: 99.08, text: "99.08%" }] } }).scene;
    const answer = await applyBuiltScene({ tourId: "t1", index: 2, built, outline: OUTLINE, run: RUN }, { backend, apiFetch: apiFetch(calls) });
    expect(answer.ok).toBe(true);
    expect(calls[0]).toEqual({ path: "/api/recordings/from-snapshot", body: { tourId: "t1", sceneKey: "scene-3", snapshotId: "snap-1", path: "data/glioma.png" } });
    expect(state.draft.content.scenes[2].layers.find((layer) => layer.kind === "image").asset).toBe(ASSET);
  });
  it("keeps the scene's words when its picture cannot be copied, and says so", async () => {
    const { backend, state } = fakeBackend({ content: placeholderContent(OUTLINE) });
    const built = checkScene({ layout: "result", seconds: 6, lines: ["Brain MRI"], narration: "A scan.", picture: { path: "data/glioma.png" }, result: { heading: "Glioma", rows: [{ label: "Confidence", value: 99.08, text: "99.08%" }] } }).scene;
    const answer = await applyBuiltScene({ tourId: "t1", index: 2, built, outline: OUTLINE, run: RUN }, { backend, apiFetch: apiFetch([], copyFails) });
    expect(answer.ok).toBe(true);
    expect(answer.warning).toMatch(/glioma.png: That picture is too big/);
    const layers = state.draft.content.scenes[2].layers;
    expect(layers.some((layer) => layer.kind === "image")).toBe(false);
    expect(layers.some((layer) => layer.kind === "result")).toBe(true);
  });
  it("reads the draft again and tries once more when someone saved it in between", async () => {
    const { backend, state } = fakeBackend({ content: placeholderContent(OUTLINE), revisionBumps: 2 });
    const answer = await applyBuiltScene({ tourId: "t1", index: 0, built: statement(), outline: OUTLINE, run: RUN }, { backend, apiFetch: apiFetch([]) });
    expect(answer.ok).toBe(true);
    expect(state.draft.revision).toBe(4);
  });
  it("gives up after several tries, and removes the diagram it made", async () => {
    const { backend, state } = fakeBackend({ content: placeholderContent(OUTLINE), revisionBumps: 99 });
    const built = checkScene({ layout: "diagram", seconds: 8, lines: ["Models"], narration: "Hi.", diagram: { name: "Ensemble", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] } }).scene;
    const answer = await applyBuiltScene({ tourId: "t1", index: 1, built, outline: OUTLINE, run: RUN }, { backend, apiFetch: apiFetch([]) });
    expect(answer.ok).toBe(false);
    expect(answer.message).toMatch(/kept changing/);
    expect(state.diagrams).toHaveLength(0);
    expect(state.deleted).toEqual(["00000000-0000-4000-8000-000000000001"]);
  });
  it("leaves a scene the creator already changed alone, removes what it made for it, and says so", async () => {
    const content = placeholderContent(OUTLINE);
    content.scenes[1] = { ...content.scenes[1], layers: [{ key: "layer-1", kind: "text", text: "Mine", size: "small", style: "plain", x: 0, y: 0, w: 1000 }] };
    const { backend, state } = fakeBackend({ content });
    const built = checkScene({ layout: "diagram", seconds: 8, lines: ["Models"], narration: "Hi.", diagram: { name: "Ensemble", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] } }).scene;
    const answer = await applyBuiltScene({ tourId: "t1", index: 1, built, outline: OUTLINE, run: RUN }, { backend, apiFetch: apiFetch([]) });
    expect(answer).toMatchObject({ ok: true, kept: true });
    expect(answer.warning).toMatch(/changed in the editor/);
    expect(state.draft.content.scenes[1].layers[0].text).toBe("Mine");
    expect(state.diagrams).toHaveLength(0);
  });
  it("fails clearly when the diagram cannot be added, and when the draft cannot be read", async () => {
    const built = checkScene({ layout: "diagram", seconds: 8, lines: ["Models"], narration: "Hi.", diagram: { name: "Ensemble", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] } }).scene;
    const failing = fakeBackend({ content: placeholderContent(OUTLINE), failDiagram: true });
    expect((await applyBuiltScene({ tourId: "t1", index: 1, built, outline: OUTLINE, run: RUN }, { backend: failing.backend, apiFetch: apiFetch([]) })).message).toMatch(/diagram couldn't be added/);
    const noDraft = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) };
    expect((await applyBuiltScene({ tourId: "t1", index: 0, built: statement(), outline: OUTLINE, run: RUN }, { backend: noDraft, apiFetch: apiFetch([]) })).message).toMatch(/draft couldn't be read/);
  });
});

describe("shouldRetryOnce", () => {
  it("lets a scene try again once, and then shows the failure", () => {
    expect(shouldRetryOnce(undefined, 3)).toBe(true);
    expect(shouldRetryOnce({}, 3)).toBe(true);
    expect(shouldRetryOnce({ 3: true }, 3)).toBe(false);
    expect(shouldRetryOnce({ 3: true }, "3")).toBe(false);
    expect(shouldRetryOnce({ 2: true }, 3)).toBe(true);
  });
});
