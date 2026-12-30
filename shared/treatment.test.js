import { describe, expect, it } from "vitest";
import { checkTreatment, treatmentToScenes } from "./treatment.js";
import { validateTour } from "./tour-schema.js";

const PROMPT = "Plateful is a food delivery app. 92% of orders arrive on time, and the average trip is 31 minutes. Show how an order travels.";
const scene = (extra = {}) => ({ seconds: 8, metaphor: "a paper boat crossing a table-top bay", signature: "the boat sails across while a lamp sweeps over it", idea: "Five stops along one route with an order token travelling between them, lighting each stop.", narration: "An order leaves the app and reaches your door in about 31 minutes.", facts: { title: "From tap to doorstep", stops: ["Customer", "App", "Restaurant"], note: "Average trip: 31 minutes" }, skills: ["snow-assembly-line-diagram"], ...extra });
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
  it("asks every scene for the picture it is and the one move it makes", () => {
    expect(check(treatment([scene({ metaphor: "" }), scene()])).problems.join()).toMatch(/scene 1: metaphor must be/);
    expect(check(treatment([scene(), scene({ signature: "move" })])).problems.join()).toMatch(/scene 2: signature must be/);
  });
  it("puts the principal skill first in every scene and needs one when the index is known", () => {
    const ids = ["snow-ink-wash", "snow-assembly-line-diagram", "snow-aurora"];
    const out = check({ ...treatment([scene({ skills: ["snow-aurora"] }), scene({ skills: [] })]), principal: "snow-ink-wash" }, { skillIds: ids });
    expect(out.ok).toBe(true);
    expect(out.treatment.principal).toBe("snow-ink-wash");
    expect(out.treatment.scenes.map((item) => item.skills)).toEqual([["snow-ink-wash", "snow-aurora"], ["snow-ink-wash"]]);
    expect(check(treatment(), { skillIds: ids }).problems.join()).toMatch(/principal/);
    expect(check({ ...treatment(), principal: "snow-nope" }, { skillIds: ids }).problems.join()).toMatch(/principal: "snow-nope" is not a skill/);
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
    expect(scenes[0].plan).toMatchObject({ metaphor: "a paper boat crossing a table-top bay", signature: expect.stringContaining("sails across") });
    expect(validateTour({ schema: 2, scenes }).ok).toBe(true);
  });
});

describe("pictures of the project", () => {
  const LIST = ["docs/shot.png", "assets/logo.png", "assets/a.png", "assets/b.png"];
  const opts = { pictures: LIST };
  it("accepts a picture from the repository's list and carries it into the scene's plan", () => {
    const out = check(treatment([scene({ picture: "docs/shot.png" }), scene()]), opts);
    expect(out.ok).toBe(true);
    expect(treatmentToScenes(out.treatment)[0].plan.picture).toEqual({ path: "docs/shot.png" });
    expect(validateTour({ schema: 2, scenes: treatmentToScenes(out.treatment) }).ok).toBe(true);
  });
  it("refuses a path that is not in the list, or no list at all", () => {
    expect(check(treatment([scene({ picture: "../../etc/passwd" }), scene()]), opts).problems.join()).toMatch(/not one of the repository's pictures/);
    expect(check(treatment([scene({ picture: "docs/shot.png" }), scene()])).problems.join()).toMatch(/not one of the repository's pictures/);
  });
  it("uses a picture once and at most three in a film", () => {
    expect(check(treatment([scene({ picture: "docs/shot.png" }), scene({ picture: "docs/shot.png" })]), opts).problems.join()).toMatch(/already used/);
    const four = LIST.map((picture) => scene({ picture, seconds: 5, narration: "Short line here." }));
    expect(check(treatment(four), opts).problems.join()).toMatch(/at most 3 scenes/);
  });
});

describe("the longest film", () => {
  it("is a minute and a half", () => {
    const six = Array.from({ length: 6 }, () => scene({ seconds: 16, narration: "Short line here." }));
    expect(check(treatment(six)).problems.join()).toMatch(/add up to 96 seconds. Keep the whole film to 90 seconds/);
    const five = Array.from({ length: 5 }, () => scene({ seconds: 18, narration: "Short line here." }));
    expect(check(treatment(five)).ok).toBe(true);
  });
});