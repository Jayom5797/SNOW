import { describe, expect, it } from "vitest";
import { checkCodeSource, checkPublicStory, checkScript, cleanSignature, contentOfStory, followUpFor, missingAnswers, plainWords, scenesOfStory } from "./story.js";
import { validateTour } from "./tour-schema.js";

const answers = {
  who: "My sister forgets which plants to water, so I built this for her.",
  why: "I wanted a reminder that knows each plant and tells her on the right day.",
  hard: "The reminders fired twice because the timer restarted after every deploy.",
  worked: "Saving the last reminder date in the database stopped the double messages.",
  proud: "My sister has not lost a plant since 3 weeks ago.",
};
const FILE = ["import db", "", "def remind(plant):", "    if plant.last_sent == today():", "        return"];
const linesOf = (path) => (path === "app/remind.py" ? FILE : null);
const line = (part, text, id) => ({ part, text, source: { kind: "answer", id } });
const good = {
  lines: [
    line("opening", "My sister forgets which plants to water.", "who"),
    line("why", "I wanted a reminder that knows each plant.", "why"),
    line("bug", "The reminders fired twice after every deploy.", "hard"),
    { part: "claim", text: "It skips a plant already reminded today.", source: { kind: "code", path: "app/remind.py", start_line: 3, end_line: 5, quote: "if plant.last_sent == today():" } },
    line("proud", "My sister has not lost a plant since 3 weeks ago.", "proud"),
  ],
};
const check = (lines) => checkScript({ lines }, { answers, linesOf });

describe("checkScript", () => {
  it("accepts lines that stay with the answers and quoted code", () => {
    const out = check(good.lines);
    expect(out.ok).toBe(true);
    expect(out.lines).toHaveLength(5);
  });
  it("refuses a feeling, a figure or an event the creator did not say", () => {
    expect(check([...good.lines, line("why", "I was frustrated and almost gave up on the reminder.", "why")]).problems.join()).toMatch(/did not say/);
    expect(check([...good.lines, line("proud", "My sister has not lost 12 plants.", "proud")]).problems.join()).toMatch(/figures 12/);
    expect(check([...good.lines, line("why", "Thousands of gardeners across Europe rely on it daily.", "why")]).problems.join()).toMatch(/says more than/);
  });
  it("refuses an answer that was never given and a quote that is not in the file", () => {
    expect(check([...good.lines, line("next", "More plants soon.", "next")]).problems.join()).toMatch(/no answer "next"/);
    expect(check([good.lines[0], good.lines[1], { part: "claim", text: "It emails her.", source: { kind: "code", path: "app/remind.py", start_line: 1, end_line: 2, quote: "send_email(plant)" } }]).problems.join()).toMatch(/quote is not in/);
    expect(checkCodeSource({ path: "nope.py", start_line: 1, end_line: 1, quote: "import" }, linesOf)).toMatch(/not one of the files/);
  });
});

describe("answers, follow-ups and plain words", () => {
  it("lists the required questions still open", () => {
    expect(missingAnswers({ who: "x", why: "y" })).toEqual(["hard", "proud"]);
  });
  it("asks one follow-up only when an answer is thin", () => {
    expect(followUpFor("why", "For fun")).toMatch(/a little more/);
    expect(followUpFor("why", "I wanted a reminder that knows each plant well.")).toBeNull();
  });
  it("swaps technical words for everyday ones", () => {
    expect(plainWords("The queue waits, then we deploy the API.")).toBe("The waiting line for jobs waits, then we put online the way for programs to ask each other things.");
  });
});

describe("the video of a story", () => {
  const signature = { name: "Utsav", line: "Built for my sister.", link: "https://example.com/plants" };
  const journey = ["First commit on 3 November 2026.", "Latest commit on 20 December 2026."];
  it("makes a valid tour with the parts in order, the claim traced to its lines and a signed ending", () => {
    const content = contentOfStory({ lines: check(good.lines).lines, signature, journey, vibe: "notebook", audience: "recruiter", repo: { owner: "u", name: "plants", commit: "a".repeat(40) } });
    expect(validateTour(content).errors).toEqual([]);
    expect(content.scenes.map((scene) => scene.title)).toEqual(["Who it's for", "Why I built it", "The bug that fought back", "In the code", "What I'm proud of", "The journey", "Utsav"].map((title) => (title === "Utsav" ? "Made by" : title)));
    expect(content.story.claims[0].url).toBe(`https://github.com/u/plants/blob/${"a".repeat(40)}/app/remind.py#L3-L5`);
  });
  it("leaves out parts with nothing to say", () => {
    expect(scenesOfStory({ lines: [], signature: {} })).toEqual([]);
  });
  it("keeps only a https link and checks the public story", () => {
    expect(cleanSignature({ name: "a", link: "javascript:alert(1)" }).link).toBe("");
    expect(checkPublicStory({ vibe: "notebook", audience: "family", answers: {} }).map((error) => error.path)).toContain("story.answers");
  });
});

describe("the length of a story video", () => {
  it("never plans more than 90 seconds", () => {
    const long = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty ".repeat(3);
    const lines = ["opening", "why", "bug", "claim", "proud", "change", "next"].map((part) => ({ part, text: long, source: { kind: "creator" } }));
    const scenes = scenesOfStory({ lines, signature: { name: "A" }, journey: [long, long] });
    expect(scenes.reduce((sum, scene) => sum + scene.duration_ms, 0)).toBeLessThanOrEqual(90000);
    expect(Math.min(...scenes.map((scene) => scene.duration_ms))).toBeGreaterThanOrEqual(5000);
  });
});

describe("what a story scene writes on screen", () => {
  it("never cuts a sentence: long lines stay in the narration, the bug scene shows short labels, the journey shows dates", () => {
    const long = "The reminders were sent twice every single time because the timer started again after each restart.";
    const scenes = scenesOfStory({ lines: [{ part: "why", text: long, source: { kind: "creator" } }, { part: "bug", text: long, source: { kind: "answer", id: "hard" } }, { part: "bug", text: long, source: { kind: "answer", id: "worked" } }], signature: {}, journey: ['First commit on 3 November 2026: "Start".', 'Latest commit on 20 December 2026: "Fix".'] });
    expect(scenes[0].plan.facts).toEqual({ title: "Why I built it" });
    expect(scenes[1].plan.facts.stops).toEqual(["The problem", "What worked"]);
    expect(scenes[2].plan.facts.stops).toEqual(["First commit, 3 November 2026", "Latest commit, 20 December 2026"]);
    expect(JSON.stringify(scenes.map((scene) => scene.plan.facts))).not.toContain("...");
    expect(scenes[0].notes).toBe(long);
  });
});
