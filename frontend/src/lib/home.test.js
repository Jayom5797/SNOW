import { describe, expect, it } from "vitest";
import { describeTours, latestVersions, nextAction, progressText, publishText, startSteps, tourProgress } from "./home.js";

const repo = (id, status = "ready") => ({ id, github_owner: "o", github_name: id, snapshots: [{ status }] });
const content = (...recorded) => ({ scenes: recorded.map((has, i) => ({ key: `scene-${i + 1}`, ...(has ? { recording: { id: `r${i}` } } : {}) })) });
const tour = (over) => ({ id: "t1", title: "Tour", total: 0, recorded: 0, version: 0, firstUnrecordedKey: null, ...over });

describe("tourProgress", () => {
  it("counts scenes and recordings and names the first scene without one", () => {
    expect(tourProgress(content(true, false, false))).toEqual({ total: 3, recorded: 1, firstUnrecordedKey: "scene-2" });
  });
  it("copes with no content", () => {
    expect(tourProgress(null)).toEqual({ total: 0, recorded: 0, firstUnrecordedKey: null });
  });
});

describe("describeTours", () => {
  it("joins progress, repository and the newest version, whether the draft is an object or a list", () => {
    const rows = [
      { id: "a", title: "A", visibility: "unlisted", slug: "s", updated_at: "2026-12-01", repository: { github_owner: "me", github_name: "app" }, draft: { content: content(true, true) } },
      { id: "b", title: "B", visibility: "private", slug: "t", updated_at: "2026-12-02", repository: [{ github_owner: "me", github_name: "lib" }], draft: [{ content: content(false) }] },
    ];
    const out = describeTours(rows, [{ tour_id: "a", version: 1 }, { tour_id: "a", version: 3 }, { tour_id: "a", version: 2 }]);
    expect(out[0]).toMatchObject({ id: "a", repository: "me/app", total: 2, recorded: 2, version: 3 });
    expect(out[1]).toMatchObject({ id: "b", repository: "me/lib", total: 1, recorded: 0, version: 0 });
  });
  it("handles a missing repository or draft", () => {
    expect(describeTours([{ id: "x", title: "X" }], [])[0]).toMatchObject({ repository: null, total: 0, version: 0 });
  });
});

describe("latestVersions", () => {
  it("keeps the highest number per tour", () => {
    expect(latestVersions([{ tour_id: "a", version: 2 }, { tour_id: "a", version: 1 }, { tour_id: "b", version: 1 }])).toEqual(new Map([["a", 2], ["b", 1]]));
  });
});

describe("startSteps", () => {
  it("makes the first step that is not true the current one", () => {
    expect(startSteps({ repositories: [], tours: [] }).current).toBe("import");
    expect(startSteps({ repositories: [repo("a", "running")], tours: [] }).current).toBe("import");
    expect(startSteps({ repositories: [repo("a")], tours: [] }).current).toBe("plan");
    expect(startSteps({ repositories: [repo("a")], tours: [tour({ total: 2 })] }).current).toBe("record");
    expect(startSteps({ repositories: [repo("a")], tours: [tour({ total: 2, recorded: 1 })] }).current).toBe("publish");
    expect(startSteps({ repositories: [repo("a")], tours: [tour({ total: 2, recorded: 1, version: 1 })] }).current).toBeNull();
  });
  it("marks done, current and todo", () => {
    const { steps } = startSteps({ repositories: [repo("a")], tours: [] });
    expect(steps.map((step) => step.state)).toEqual(["done", "current", "todo", "todo"]);
  });
});

describe("nextAction", () => {
  it("asks for an import first, and points at the import form", () => {
    expect(nextAction({ repositories: [], tours: [] })).toMatchObject({ step: "import", href: "#import" });
  });
  it("then offers to plan a video on a ready repository, with the by-hand route as the second choice", () => {
    const action = nextAction({ repositories: [repo("r1")], tours: [] });
    expect(action).toMatchObject({ step: "plan", href: "/make?repository=r1", secondary: { href: "/tours" } });
  });
  it("sends recording straight to the first scene without a recording", () => {
    const action = nextAction({ repositories: [repo("r1")], tours: [tour({ id: "t9", title: "Demo", total: 3, firstUnrecordedKey: "scene-1" })] });
    expect(action).toMatchObject({ step: "record", href: "/tours/t9?record=scene-1" });
  });
  it("asks for a scene when the tour has none", () => {
    expect(nextAction({ repositories: [repo("r1")], tours: [tour({ id: "t9" })] })).toMatchObject({ step: "record", href: "/tours/t9" });
  });
  it("then opens the publish panel on the tour that has recordings", () => {
    const action = nextAction({ repositories: [repo("r1")], tours: [tour({ id: "t1", total: 2 }), tour({ id: "t2", title: "Second", total: 2, recorded: 2, firstUnrecordedKey: null })] });
    expect(action).toMatchObject({ step: "publish", href: "/tours/t2?panel=publish" });
    expect(action.body).toContain("2 recorded scenes");
  });
  it("is null when all four steps are done", () => {
    expect(nextAction({ repositories: [repo("r1")], tours: [tour({ total: 1, recorded: 1, version: 1 })] })).toBeNull();
  });
});

describe("texts", () => {
  it("says how far a tour is", () => {
    expect(progressText(tour())).toBe("No scenes yet");
    expect(progressText(tour({ total: 1 }))).toBe("1 scene, not recorded");
    expect(progressText(tour({ total: 4 }))).toBe("4 scenes, none recorded");
    expect(progressText(tour({ total: 4, recorded: 3 }))).toBe("3 of 4 scenes recorded");
    expect(progressText(tour({ total: 4, recorded: 4 }))).toBe("All 4 scenes recorded");
    expect(progressText(tour({ total: 1, recorded: 1 }))).toBe("1 scene, recorded");
  });
  it("says whether it is published", () => {
    expect(publishText(tour())).toBe("Not published");
    expect(publishText(tour({ version: 2 }))).toBe("Published, version 2");
  });
});
