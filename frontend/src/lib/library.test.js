import { describe, expect, it } from "vitest";
import { TYPES, ago, buildFolders, buildItems, buildTags, countByType, duration, fileSize, filterItems, readScope, recent, writeScope } from "./library.js";

const R1 = { id: "r1", github_owner: "acme", github_name: "api" };
const R2 = { id: "r2", github_owner: "acme", github_name: "web" };
const R3 = { id: "r3", github_owner: "acme", github_name: "empty" };
const tours = [
  { id: "t1", title: "How uploads work", visibility: "public", updated_at: "2026-12-10T10:00:00Z", repository_id: "r1", draft: [{ content: { scenes: [{ key: "a", recording: "x" }, { key: "b" }, { key: "c", recording: "y" }] } }] },
  { id: "t2", title: "Web tour", visibility: "private", updated_at: "2026-12-12T10:00:00Z", repository_id: "r2", draft: { content: { scenes: [] } } },
];
const diagrams = [
  { id: "d1", name: "Upload flow", repository_id: "r1", updated_at: "2026-12-11T10:00:00Z", repository: { github_owner: "acme", github_name: "api" }, content: { nodes: [{ references: [{ path: "a.py" }] }, { references: [] }], edges: [{}] } },
  { id: "d2", name: "Blank", repository_id: "r2", updated_at: "2026-12-01T10:00:00Z", content: { nodes: [], edges: [] } },
  { id: "d3", name: "Boxes only", repository_id: "r2", updated_at: "2026-12-02T10:00:00Z", content: { nodes: [{ references: [] }], edges: [] } },
];
const media = [
  { id: "m1", kind: "image", status: "ready", size_bytes: 340000, created_at: "2026-12-13T10:00:00Z", scene_key: "scene-1", tour_id: "t1", tour: { title: "How uploads work", repository_id: "r1" } },
  { id: "m2", kind: "audio", status: "ready", size_bytes: 90000, duration_ms: 65000, created_at: "2026-12-09T10:00:00Z", scene_key: "scene-2", tour_id: "t1", tour: [{ title: "How uploads work", repository_id: "r1" }] },
  { id: "m3", kind: "video", status: "ready", size_bytes: 3 * 1024 * 1024, duration_ms: 5000, created_at: "2026-12-08T10:00:00Z", scene_key: "scene-1", tour_id: "t2", tour: { title: "Web tour", repository_id: "r2" } },
  { id: "m4", kind: "audio", status: "pending", size_bytes: null, created_at: "2026-12-14T10:00:00Z", scene_key: "scene-9", tour_id: "t2", tour: { title: "Web tour", repository_id: "r2" } },
];
const items = buildItems({ repositories: [R1, R2, R3], tours, diagrams, media });

describe("the Library's items", () => {
  it("makes one item per tour, diagram, picture and ready recording, and skips an upload that is not finished", () => {
    expect(items).toHaveLength(2 + 3 + 3);
    expect(items.filter((item) => item.id === "m4")).toHaveLength(0);
    expect(countByType(items)).toEqual({ tour: 2, diagram: 3, picture: 1, recording: 2, total: 8 });
  });
  it("describes each item from its own data", () => {
    const tour = items.find((item) => item.id === "t1");
    expect(tour).toMatchObject({ type: "tour", repository: "acme/api", detail: "3 scenes, 2 with narration", tags: ["Public", "Has narration"] });
    expect(items.find((item) => item.id === "t2")).toMatchObject({ detail: "0 scenes, 0 with narration", tags: ["Private"] });
    expect(items.find((item) => item.id === "d1")).toMatchObject({ detail: "2 boxes, 1 connection", tags: ["Linked to code"], repository: "acme/api" });
    expect(items.find((item) => item.id === "d2").tags).toEqual(["Empty"]);
    expect(items.find((item) => item.id === "d3").tags).toEqual(["No code linked"]);
    expect(items.find((item) => item.id === "m1")).toMatchObject({ type: "picture", name: "Picture in How uploads work", detail: "332 KB", repository: "acme/api" });
    expect(items.find((item) => item.id === "m2")).toMatchObject({ type: "recording", name: "Voice of scene-2 in How uploads work", detail: "1:05, 88 KB", tags: ["Voice only"] });
    expect(items.find((item) => item.id === "m3")).toMatchObject({ tags: ["With camera"], detail: "0:05, 3.0 MB" });
  });
  it("links each item to the page where it is worked on, and brings the person back", () => {
    expect(items.find((item) => item.id === "t1").href).toBe("/tours/t1?from=%2Flibrary");
    expect(items.find((item) => item.id === "d1").href).toBe("/diagrams/d1?from=%2Flibrary");
    expect(items.find((item) => item.id === "m3").href).toBe("/tours/t2?from=%2Flibrary");
    expect(buildItems({ repositories: [R1], tours, diagrams: [], media: [] }, "/library?repo=r1")[0].href).toBe("/tours/t1?from=%2Flibrary%3Frepo%3Dr1");
  });
  it("copes with rows that have no repository or no content", () => {
    const odd = buildItems({ repositories: [], tours: [{ id: "x", title: "No repo", visibility: "private", updated_at: null, repository_id: null, draft: null }], diagrams: [{ id: "y", name: "Odd", repository_id: "z", content: null }], media: [{ id: "w", kind: "image", status: "ready", size_bytes: 10, created_at: null, tour_id: null, tour: null }] });
    expect(odd).toHaveLength(3);
    expect(odd.map((item) => item.repository)).toEqual([null, null, null]);
    expect(odd.find((item) => item.id === "w").href).toBeNull();
  });
});

describe("folders, tags and filters", () => {
  it("lists every repository as a folder with its counts, the fullest first, empty ones included", () => {
    const folders = buildFolders([R1, R2, R3], items);
    expect(folders.map((folder) => [folder.name, folder.counts.total])).toEqual([["acme/api", 4], ["acme/web", 4], ["acme/empty", 0]]);
    expect(folders[0].counts).toMatchObject({ tour: 1, diagram: 1, picture: 1, recording: 1 });
    expect(folders[2].counts.total).toBe(0);
  });
  it("counts each tag once per item, most used first", () => {
    expect(buildTags(items)).toEqual([
      { tag: "Empty", count: 1 },
      { tag: "Has narration", count: 1 },
      { tag: "Linked to code", count: 1 },
      { tag: "No code linked", count: 1 },
      { tag: "Picture", count: 1 },
      { tag: "Private", count: 1 },
      { tag: "Public", count: 1 },
      { tag: "Voice only", count: 1 },
      { tag: "With camera", count: 1 },
    ]);
    const twice = [...items, { ...items.find((item) => item.id === "t2"), id: "t3" }];
    expect(buildTags(twice)[0]).toEqual({ tag: "Private", count: 2 });
  });
  it("narrows by repository, type and tag together, and by a search that ignores case", () => {
    expect(filterItems(items, { repositoryId: "r2" }).map((item) => item.id).sort()).toEqual(["d2", "d3", "m3", "t2"]);
    expect(filterItems(items, { repositoryId: "r2", type: "diagram" }).map((item) => item.id).sort()).toEqual(["d2", "d3"]);
    expect(filterItems(items, { tag: "Linked to code" }).map((item) => item.id)).toEqual(["d1"]);
    expect(filterItems(items, { query: "UPLOAD" }).map((item) => item.id).sort()).toEqual(["d1", "m1", "m2", "t1"]);
    expect(filterItems(items, { query: "acme/web" })).toHaveLength(4);
    expect(filterItems(items, { query: "private" }).map((item) => item.id)).toEqual(["t2"]);
    expect(filterItems(items, { query: "nothing like this" })).toEqual([]);
    expect(filterItems(items)).toHaveLength(8);
  });
  it("puts the newest first and stops at the limit, without changing the list it was given", () => {
    const before = items.map((item) => item.id).join();
    const top = recent(items, 3);
    expect(top.map((item) => item.id)).toEqual(["m1", "t2", "d1"]);
    expect(items.map((item) => item.id).join()).toBe(before);
    expect(recent(items, 100)).toHaveLength(8);
  });
});

describe("how things are written", () => {
  it("writes lengths and sizes", () => {
    expect(duration(65000)).toBe("1:05");
    expect(duration(0)).toBe("0:00");
    expect(duration(null)).toBe("0:00");
    expect(fileSize(500)).toBe("1 KB");
    expect(fileSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });
  it("says how long ago, and gives a date after a month", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    expect(ago("2026-12-20T11:59:50Z", now)).toBe("Just now");
    expect(ago("2026-12-20T11:55:00Z", now)).toBe("5 minutes ago");
    expect(ago("2026-12-20T11:00:00Z", now)).toBe("1 hour ago");
    expect(ago("2026-12-17T12:00:00Z", now)).toBe("3 days ago");
    expect(ago("2026-10-01T12:00:00Z", now)).toMatch(/2026/);
    expect(ago("nonsense", now)).toBe("Unknown");
    expect(ago(null, now)).toBe("Unknown");
  });
});

describe("the scope in the address", () => {
  const folders = buildFolders([R1, R2], items);
  it("reads a scope and drops values that are not valid", () => {
    expect(readScope("?repo=r1&type=diagram&tag=Private&q=up&view=tags", folders)).toEqual({ repositoryId: "r1", type: "diagram", tag: "Private", query: "up", view: "tags" });
    expect(readScope("?repo=gone&type=nope&view=other", folders)).toEqual({ repositoryId: null, type: null, tag: null, query: "", view: "folders" });
    expect(readScope("", folders).repositoryId).toBeNull();
    expect(readScope(`?q=${"x".repeat(300)}`, folders).query).toHaveLength(80);
  });
  it("writes only what is set, and what it writes reads back the same", () => {
    expect(writeScope({ repositoryId: null, type: null, tag: null, query: "", view: "folders" })).toBe("");
    const scope = { repositoryId: "r2", type: "tour", tag: "Has narration", query: "web tour", view: "tags" };
    expect(readScope(writeScope(scope), folders)).toEqual(scope);
  });
  it("knows exactly four kinds of item", () => {
    expect(TYPES).toEqual(["tour", "diagram", "picture", "recording"]);
  });
});
