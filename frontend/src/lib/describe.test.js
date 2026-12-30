import { describe, expect, it, vi } from "vitest";
import { contentOf, moveScene, planFromProposal, recallFilm, rememberFilm, removeScene, setHeadline, setNarration, setSeconds, startDirect, statesOfDraft, totalSeconds, whyNotFilm, whyNotPrompt } from "./describe.js";
import { validateTour } from "../../../shared/tour-schema.js";

const scene = (n, extra = {}) => ({ seconds: 8, idea: `Idea ${n}: five stops along one route with a token moving along it.`, narration: `Narration for scene ${n} goes here.`, facts: { title: `Scene ${n}`, stops: ["A", "B"] }, skills: ["snow-assembly-line-diagram"], ...extra });
const proposal = { kind: "treatment", title: "How it works", style: { id: "swiss", chosen_by: "auto", why: "Structure." }, scenes: [scene(1), scene(2), scene(3)] };

describe("whyNotPrompt", () => {
  it("asks for enough, and not too much", () => {
    expect(whyNotPrompt("short")).toMatch(/at least 20/);
    expect(whyNotPrompt("x".repeat(4001))).toMatch(/4000/);
    expect(whyNotPrompt("An explainer about how a vaccine trains the immune system.")).toBeNull();
  });
});

describe("startDirect", () => {
  it("sends the prompt, the length and the style to the direct mode", async () => {
    const apiFetch = vi.fn(async () => ({ ok: true, data: { id: "11111111-1111-4111-8111-111111111111" } }));
    const out = await startDirect(apiFetch, { repositoryId: "r", prompt: "  About tea.  ", seconds: 45, style: { id: "auto" } });
    expect(out).toEqual({ ok: true, id: "11111111-1111-4111-8111-111111111111" });
    expect(apiFetch.mock.calls[0][1].body).toEqual({ type: "run_agent", agent: "tour_builder", mode: "direct", repositoryId: "r", goal: "About tea.", seconds: 45, style: { id: "auto" } });
  });
  it("leaves out an unset length and reports the server's words when refused", async () => {
    const apiFetch = vi.fn(async () => ({ ok: false, status: 429, data: { error: "An agent run is already going." } }));
    expect(await startDirect(apiFetch, { repositoryId: "r", prompt: "x" })).toEqual({ ok: false, message: "An agent run is already going." });
    expect("seconds" in apiFetch.mock.calls[0][1].body).toBe(false);
  });
});

describe("the plan the page edits", () => {
  const plan = planFromProposal(proposal);
  it("reads the proposal", () => {
    expect(plan.title).toBe("How it works");
    expect(plan.scenes).toHaveLength(3);
    expect(plan.style.id).toBe("swiss");
    expect(planFromProposal({}).scenes).toEqual([]);
  });
  it("edits one scene at a time without changing the input", () => {
    expect(setNarration(plan, 1, "New words for the scene.").scenes[1].narration).toBe("New words for the scene.");
    expect(plan.scenes[1].narration).toMatch(/scene 2/);
    expect(setHeadline(plan, 0, "A new headline").scenes[0].facts.title).toBe("A new headline");
    expect(setSeconds(plan, 0, 99).scenes[0].seconds).toBe(20);
    expect(setSeconds(plan, 0, 1).scenes[0].seconds).toBe(4);
    expect(totalSeconds(plan)).toBe(24);
  });
  it("removes and moves scenes, never below two", () => {
    expect(removeScene(plan, 0).scenes.map((item) => item.facts.title)).toEqual(["Scene 2", "Scene 3"]);
    expect(removeScene(removeScene(plan, 0), 0).scenes).toHaveLength(2);
    expect(moveScene(plan, 2, 0).scenes.map((item) => item.facts.title)).toEqual(["Scene 3", "Scene 1", "Scene 2"]);
    expect(moveScene(plan, 0, 9)).toBe(plan);
  });
  it("says why a plan cannot be made yet", () => {
    expect(whyNotFilm(plan)).toBeNull();
    expect(whyNotFilm({ ...plan, title: " " })).toMatch(/name/);
    expect(whyNotFilm(setHeadline(plan, 1, ""))).toMatch(/Scene 2 needs/);
    expect(whyNotFilm(setNarration(plan, 2, "no"))).toMatch(/Scene 3 needs/);
  });
  it("makes a tour draft the format accepts, with the style and the finishing for it", () => {
    const content = contentOf(plan);
    expect(validateTour(content).ok).toBe(true);
    expect(content.scenes).toHaveLength(3);
    expect(content.style.id).toBe("swiss");
    expect(content.fx).toEqual({ breathe: true, clean_boxes: true });
    expect(contentOf({ ...plan, style: undefined }).fx.hud).toBe(true);
  });
});

describe("remembering and reading a film", () => {
  const store = new Map();
  vi.stubGlobal("window", { localStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) } });
  it("remembers the tour and the number of scenes", () => {
    rememberFilm("job-1", { tourId: "11111111-1111-4111-8111-111111111111", count: 5 });
    expect(recallFilm("job-1")).toEqual({ tourId: "11111111-1111-4111-8111-111111111111", count: 5 });
    expect(recallFilm("job-unknown")).toBeNull();
    window.localStorage.setItem("snow.describe.bad", JSON.stringify({ tourId: "not-an-id", count: 5 }));
    expect(recallFilm("bad")).toBeNull();
  });
  it("tells which scenes are done from the draft", () => {
    const content = { scenes: [{ key: "scene-1", composition: { source: "a" } }, { key: "scene-2" }] };
    expect(statesOfDraft(content, 3)).toEqual(["ready", "waiting", "waiting"]);
  });
});

describe("a plan keeps what makes the film a picture", () => {
  const proposal = { title: "Film", scenes: [{ seconds: 8, idea: "A lantern over a bay at night.", narration: "Light the way.", facts: { title: "Light" }, skills: ["snow-paper-lantern"], metaphor: "a lantern swinging over a dark bay", signature: "the beam sweeps across the boat", picture: "docs/shot.png" }, { seconds: 6, idea: "Plain scene.", narration: "Plain.", facts: { title: "Plain" }, skills: [] }] };
  it("carries the metaphor, the signature move and the picture into the plan and the tour's scenes", () => {
    const plan = planFromProposal(proposal);
    expect(plan.scenes[0]).toMatchObject({ metaphor: "a lantern swinging over a dark bay", signature: "the beam sweeps across the boat", picture: "docs/shot.png" });
    expect(plan.scenes[1].metaphor).toBeUndefined();
    const scenes = contentOf(plan).scenes;
    expect(scenes[0].plan).toMatchObject({ metaphor: "a lantern swinging over a dark bay", signature: "the beam sweeps across the boat", picture: { path: "docs/shot.png" } });
    expect(scenes[1].plan.picture).toBeUndefined();
  });
});