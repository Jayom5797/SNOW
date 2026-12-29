import { describe, expect, it } from "vitest";
import { checkTreatment, treatmentToScenes } from "./treatment.js";
import { validateTour } from "./tour-schema.js";

const PROMPT = "Plateful is a food delivery app. 92% of orders arrive on time, and the average trip is 31 minutes. Show how an order travels.";
const scene = (extra = {}) => ({ seconds: 8, idea: "Five stops along one route with an order token travelling between them, lighting each stop.", narration: "An order leaves the app and reaches your door in about 31 minutes.", facts: { title: "From tap to doorstep", stops: ["Customer", "App", "Restaurant"], note: "Average trip: 31 minutes" }, skills: ["snow-assembly-line-diagram"], ...extra });
const treatment = (scenes = [scene(), scene({ facts: { title: "On time", value: 92, text: "92%" } })]) => ({ title: "How Plateful works", scenes });
const check = (input, options = {}) => checkTreatment(input, { prompt: PROMPT, ...options });

describe("checkTreatment", () => {
  it("accepts a plan whose figures are in the creator's words", () => {
    const out = check(treatment());
    expect(out.ok).toBe(true);
    expect(out.treatment.scenes).toHaveLength(2);
  });
  it("lets the director choose how many scenes, within 2 to 9", () => {
    expect(check(treatment([scene()])).problems.join()).toMatch(/2 to 9 scenes/);
    expect(check(treatment(Array.from({ length: 10 }, () => scene({ seconds: 5, narration: "Short line here." })))).problems.join()).toMatch(/2 to 9 scenes/);
    expect(check(treatment(Array.from({ length: 4 }, () => scene({ seconds: 5, narration: "Short line here." })))).ok).toBe(true);
  });
  it("refuses a figure the creator did not write, but allows counts up to ten", () => {
    const bad = check(treatment([scene(), scene({ facts: { title: "Growth", value: 87, text: "87%" } })]));
    expect(bad.ok).toBe(false);
    expect(bad.problems.join()).toMatch(/not in the creator's words: 87/);
    expect(check(treatment([scene({ narration: "Five steps take the order to the door." }), scene()])).ok).toBe(true);
    expect(check(treatment([scene({ narration: "It reaches 250000 homes today." }), scene()])).ok).toBe(false);
  });
  it("counts the figures inside lists of facts", () => {
    const out = check(treatment([scene({ facts: { title: "Trend", trend: [61, 92, 55] } }), scene()]));
    expect(out.problems.join()).toMatch(/61, 55|55, 61/);
  });
  it("limits the narration to what the seconds can say", () => {
    const long = scene({ seconds: 4, narration: "This sentence is much too long to be said in only four seconds by any narrator at all." });
    expect(check(treatment([long, scene()])).problems.join()).toMatch(/fits about 12/);
  });
  it("refuses long dashes and placeholder words", () => {
    expect(check(treatment([scene({ narration: "Orders arrive \u2014 on time, every day." }), scene()])).problems.join()).toMatch(/long dashes/);
    expect(check(treatment([scene({ facts: { title: "TBD" } }), scene()])).problems.join()).toMatch(/placeholder/);
  });
  it("checks skills against the index when there is one", () => {
    expect(check(treatment(), { skillIds: ["snow-other"] }).problems.join()).toMatch(/not a skill in the list/);
    expect(check(treatment([scene({ skills: ["../../x"] }), scene()])).problems.join()).toMatch(/not a skill/);
    expect(check(treatment([scene({ skills: [] }), scene()])).problems.join()).toMatch(/1 to 3 skills/);
  });
  it("keeps the film within the length asked for", () => {
    expect(check(treatment(), { maxSeconds: 10 }).problems.join()).toMatch(/add up to 16 seconds/);
    expect(check(treatment(), { maxSeconds: 30 }).ok).toBe(true);
  });
});

describe("treatmentToScenes", () => {
  it("makes scenes the tour format accepts, each with its plan and its narration", () => {
    const out = check(treatment());
    const scenes = treatmentToScenes(out.treatment);
    expect(scenes[0]).toMatchObject({ key: "scene-1", title: "From tap to doorstep", notes: expect.stringContaining("31 minutes"), duration_ms: 8000 });
    expect(scenes[0].plan.skills).toEqual(["snow-assembly-line-diagram"]);
    expect(validateTour({ schema: 2, scenes }).ok).toBe(true);
  });
});
