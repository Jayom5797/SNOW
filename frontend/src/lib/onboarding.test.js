import { describe, expect, it } from "vitest";
import * as walk from "./onboarding.js";

const view = { width: 1280, height: 800 };

describe("steps", () => {
  it("have unique ids, a title, a body and a way to find their control", () => {
    const ids = walk.STEPS.map((step) => step.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const step of walk.STEPS) {
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.body.length).toBeGreaterThan(20);
      expect(step.selectors.length).toBeGreaterThan(0);
      expect(step.where.startsWith("/")).toBe(true);
    }
  });
  it("use no dashes as punctuation", () => {
    for (const step of walk.STEPS) {
      for (const text of [step.title, step.body, step.missing, step.whereLabel]) expect(text).not.toMatch(/[\u2013\u2014]/);
    }
  });
  it("every page rule accepts its own way there", () => {
    for (const step of walk.STEPS) {
      if (!step.path) continue;
      const place = step.where.split("?")[0];
      const sample = place === "/tours" ? "/tours/abc" : step.whereKey?.prefix === "/make/" ? "/make/abc" : place;
      expect(step.path(sample), step.id).toBe(true);
    }
  });
});

describe("state", () => {
  it("starts idle and offers the walk once", () => {
    const state = walk.initialState();
    expect(walk.shouldOffer(state)).toBe(true);
    expect(walk.shouldOffer(walk.declineOffer(state))).toBe(false);
    expect(walk.declineOffer(state).status).toBe("dismissed");
  });
  it("does not offer again after the walk was started", () => {
    expect(walk.shouldOffer(walk.start(walk.initialState()))).toBe(false);
  });
  it("walks forward, back, and ends on the last stop", () => {
    let state = walk.start(walk.initialState());
    expect(walk.currentStep(state).id).toBe(walk.STEPS[0].id);
    state = walk.next(state);
    expect(state.index).toBe(1);
    state = walk.back(walk.back(state));
    expect(state.index).toBe(0);
    for (let i = 0; i < walk.STEPS.length - 1; i += 1) state = walk.next(state);
    expect(state.index).toBe(walk.STEPS.length - 1);
    state = walk.next(state);
    expect(state.status).toBe("done");
    expect(walk.currentStep(state)).toBeNull();
  });
  it("leaving keeps the place, and starting again resumes it", () => {
    let state = walk.next(walk.next(walk.start(walk.initialState())));
    state = walk.leave(state);
    expect(state.status).toBe("dismissed");
    expect(walk.currentStep(state)).toBeNull();
    expect(walk.buttonLabel(state)).toBe("Resume the guide");
    expect(walk.start(state).index).toBe(2);
    expect(walk.start(state, { fresh: true }).index).toBe(0);
  });
  it("labels the button by what it does", () => {
    expect(walk.buttonLabel(walk.initialState())).toBe("Make my first video");
    expect(walk.buttonLabel({ status: "done", index: 3, offered: true })).toBe("Run the guide again");
  });
  it("starting after finishing begins at the first stop", () => {
    expect(walk.start({ status: "done", index: 5, offered: true }).index).toBe(0);
  });
});

describe("saved state", () => {
  it("survives a round trip", () => {
    const state = { status: "active", index: 4, offered: true };
    expect(walk.parseState(JSON.stringify(state))).toEqual(state);
  });
  it("turns anything broken into the initial state", () => {
    for (const raw of [null, "", "not json", "42", "[]", '"x"']) expect(walk.parseState(raw)).toEqual(walk.initialState());
  });
  it("keeps the index inside the steps and the status inside the list", () => {
    const state = walk.parseState(JSON.stringify({ status: "hacked", index: 999, offered: "yes" }));
    expect(state.status).toBe("idle");
    expect(state.index).toBe(walk.STEPS.length - 1);
    expect(state.offered).toBe(false);
    expect(walk.parseState(JSON.stringify({ status: "active", index: -4 })).index).toBe(0);
    expect(walk.parseState(JSON.stringify({ status: "active", index: 1.5 })).index).toBe(0);
  });
  it("loads and saves through a storage object, and survives one that throws", () => {
    const data = new Map();
    const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
    walk.saveState(storage, { status: "active", index: 2, offered: true });
    expect(walk.loadState(storage).index).toBe(2);
    const broken = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    expect(walk.loadState(broken)).toEqual(walk.initialState());
    expect(() => walk.saveState(broken, walk.initialState())).not.toThrow();
  });
});

describe("stepMode", () => {
  const step = walk.STEPS.find((item) => item.id === "brief");
  it("is ready as soon as the control is found", () => {
    expect(walk.stepMode(step, { pathname: "/dashboard", found: true, waited: false })).toBe("ready");
  });
  it("sends the person to the right page when it is the wrong one", () => {
    expect(walk.stepMode(step, { pathname: "/dashboard", found: false, waited: false })).toBe("wrong-page");
  });
  it("waits on the right page, then explains", () => {
    expect(walk.stepMode(step, { pathname: "/make", found: false, waited: false })).toBe("waiting");
    expect(walk.stepMode(step, { pathname: "/make", found: false, waited: true })).toBe("hidden");
  });
  it("a stop with no page rule never says wrong page", () => {
    const loose = { ...walk.STEPS[0], path: null };
    expect(walk.stepMode(loose, { pathname: "/profile", found: false, waited: false })).toBe("waiting");
  });
});

describe("isOnScreen", () => {
  it("rejects missing, tiny and off-screen boxes", () => {
    expect(walk.isOnScreen(null, view)).toBe(false);
    expect(walk.isOnScreen({ top: 0, left: 0, right: 2, bottom: 2, width: 2, height: 2 }, view)).toBe(false);
    expect(walk.isOnScreen({ top: -200, left: 10, right: 100, bottom: -10, width: 90, height: 190 }, view)).toBe(false);
    expect(walk.isOnScreen({ top: 10, left: 2000, right: 2100, bottom: 80, width: 100, height: 70 }, view)).toBe(false);
  });
  it("accepts a box inside the window", () => {
    expect(walk.isOnScreen({ top: 10, left: 10, right: 110, bottom: 60, width: 100, height: 50 }, view)).toBe(true);
  });
});

describe("placeCard", () => {
  const card = { width: 340, height: 200 };
  const box = (top, left, width, height) => ({ top, left, width, height, right: left + width, bottom: top + height });
  const inside = (place) => place.top >= 12 && place.left >= 12 && place.left + card.width <= view.width - 12 && place.top + card.height <= view.height - 12;
  it("goes below when there is room", () => {
    const place = walk.placeCard(box(60, 400, 200, 40), card, view);
    expect(place.placement).toBe("below");
    expect(place.top).toBeGreaterThan(100);
    expect(inside(place)).toBe(true);
  });
  it("goes above when the control is at the bottom", () => {
    const place = walk.placeCard(box(720, 400, 200, 40), card, view);
    expect(place.placement).toBe("above");
    expect(place.top + card.height).toBeLessThan(720);
  });
  it("goes beside a tall control that has no room above or below", () => {
    const place = walk.placeCard(box(20, 10, 200, 760), card, view);
    expect(place.placement).toBe("right");
    expect(place.left).toBeGreaterThan(210);
    expect(inside(place)).toBe(true);
  });
  it("sits inside the corner when the control fills the window", () => {
    const place = walk.placeCard(box(0, 0, 1280, 800), card, view);
    expect(place.placement).toBe("inside");
    expect(inside(place)).toBe(true);
  });
  it("never leaves the window sideways", () => {
    const place = walk.placeCard(box(60, 1200, 70, 40), card, view);
    expect(inside(place)).toBe(true);
  });
  it("is a bottom sheet on a phone", () => {
    expect(walk.placeCard(box(60, 20, 200, 40), card, { width: 360, height: 640 }).placement).toBe("sheet");
  });
});
describe("the first video", () => {
  it("asks for a 10 second video with a brief the server accepts", () => {
    expect(walk.FIRST_VIDEO.seconds).toBe(10);
    expect(walk.FIRST_VIDEO.brief.length).toBeGreaterThan(20);
    expect(walk.FIRST_VIDEO.brief.length).toBeLessThanOrEqual(800);
    expect(walk.FIRST_VIDEO.brief).not.toMatch(/[\u2013\u2014]/);
  });
  it("follows the order a person works in", () => {
    expect(walk.STEPS.map((step) => step.id)).toEqual(["import", "brief", "plan", "ready", "edit", "voice", "publish", "share"]);
  });
  it("sends a person to the plan or tour this walk made, and to the general page when it is not known", () => {
    const stored = new Map([[walk.FIRST_RUN_KEY, "0a1b2c3d-1111-4222-8333-444455556666"], [walk.FIRST_TOUR_KEY, "9f8e7d6c-1111-4222-8333-444455556666"]]);
    const storage = { getItem: (key) => stored.get(key) ?? null };
    const byId = (id) => walk.STEPS.find((step) => step.id === id);
    expect(walk.whereFor(byId("plan"), storage)).toBe("/make/0a1b2c3d-1111-4222-8333-444455556666");
    expect(walk.whereFor(byId("publish"), storage)).toBe("/tours/9f8e7d6c-1111-4222-8333-444455556666");
    expect(walk.whereFor(byId("publish"), { getItem: () => null })).toBe("/tours");
    expect(walk.whereFor(byId("brief"), storage)).toBe("/make?first=1");
  });
  it("ignores a stored value that is not an id, so a changed value cannot send a person elsewhere", () => {
    const step = walk.STEPS.find((item) => item.id === "edit");
    for (const bad of ["../settings", "x", "a/b", "https://evil.example", "a".repeat(80)]) expect(walk.whereFor(step, { getItem: () => bad })).toBe("/tours");
    expect(walk.whereFor(step, { getItem() { throw new Error("blocked"); } })).toBe("/tours");
  });
  it("starts by itself only for someone with nothing yet who has not seen it", () => {
    const idle = walk.initialState();
    expect(walk.shouldAutoStart(idle, { repositories: 0, tours: 0 })).toBe(true);
    expect(walk.shouldAutoStart(idle, { repositories: 1, tours: 0 })).toBe(false);
    expect(walk.shouldAutoStart(idle, { repositories: 0, tours: 2 })).toBe(false);
    expect(walk.shouldAutoStart(walk.declineOffer(idle), { repositories: 0, tours: 0 })).toBe(false);
    expect(walk.shouldAutoStart(walk.start(idle), { repositories: 0, tours: 0 })).toBe(false);
    expect(walk.shouldAutoStart(walk.leave(walk.start(idle)), { repositories: 0, tours: 0 })).toBe(false);
  });
});
describe("isPresent", () => {
  it("accepts a control below or above the window, which only needs a scroll", () => {
    expect(walk.isPresent({ top: 1200, left: 10, right: 110, bottom: 1250, width: 100, height: 50 }, view)).toBe(true);
    expect(walk.isPresent({ top: -300, left: 10, right: 110, bottom: -250, width: 100, height: 50 }, view)).toBe(true);
  });
  it("refuses a missing, tiny or sideways box, such as a closed drawer", () => {
    expect(walk.isPresent(null, view)).toBe(false);
    expect(walk.isPresent({ top: 0, left: 0, right: 2, bottom: 2, width: 2, height: 2 }, view)).toBe(false);
    expect(walk.isPresent({ top: 0, left: -400, right: -10, bottom: 600, width: 390, height: 600 }, view)).toBe(false);
    expect(walk.isPresent({ top: 0, left: 1400, right: 1700, bottom: 600, width: 300, height: 600 }, view)).toBe(false);
  });
});