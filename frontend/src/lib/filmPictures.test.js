import { describe, expect, it, vi } from "vitest";
import { attachPictures } from "./filmPictures.js";
import { validateTour } from "../../../shared/tour-schema.js";
import { contentOf } from "./describe.js";

const ID = "0a1b2c3d-0000-4000-8000-000000000001";
const content = () => ({ schema: 2, scenes: [{ key: "scene-1", title: "A", plan: { idea: "x", picture: { path: "docs/shot.png" } } }, { key: "scene-2", title: "B", plan: { idea: "y" } }, { key: "scene-3", title: "C", plan: { idea: "z", picture: { path: "assets/logo.png" } } }] });
describe("attachPictures", () => {
  it("copies each chosen picture and remembers its copy in the scene's plan", async () => {
    const apiFetch = vi.fn(async () => ({ ok: true, data: { id: ID } }));
    const out = await attachPictures(content(), { tourId: "t", snapshotId: "s", apiFetch });
    expect(out.left).toEqual([]);
    expect(out.content.scenes[0].plan.picture).toEqual({ path: "docs/shot.png", asset: ID });
    expect(out.content.scenes[0].layers).toEqual([expect.objectContaining({ kind: "image", asset: ID, x: 1000, y: 500, w: 8000 })]);
    expect(out.content.scenes[1].plan.picture).toBeUndefined();
    expect(apiFetch).toHaveBeenCalledWith("/api/recordings/from-snapshot", { method: "POST", body: { tourId: "t", sceneKey: "scene-1", snapshotId: "s", path: "docs/shot.png" } });
  });
  it("leaves a picture out, and says so, when it can't be copied", async () => {
    const apiFetch = vi.fn(async (_url, { body }) => (body.path.endsWith("logo.png") ? { ok: false, data: { error: "That picture wasn't found in the repository." } } : { ok: true, data: { id: ID } }));
    const out = await attachPictures(content(), { tourId: "t", snapshotId: "s", apiFetch });
    expect(out.content.scenes[2].plan.picture).toBeUndefined();
    expect(out.left).toEqual(["logo.png: That picture wasn't found in the repository."]);
  });
  it("copies nothing without a snapshot", async () => {
    const apiFetch = vi.fn();
    const out = await attachPictures(content(), { tourId: "t", snapshotId: null, apiFetch });
    expect(apiFetch).not.toHaveBeenCalled();
    expect(out.left).toHaveLength(2);
  });
});

describe("the film's tour with a copied picture", () => {
  it("is a valid tour, with the picture as a layer of its scene", async () => {
    const plan = { title: "Film", scenes: [{ seconds: 8, idea: "A lantern over a bay at night.", narration: "Light the way.", facts: { title: "Light" }, skills: ["snow-paper-lantern"], picture: "docs/shot.png" }, { seconds: 6, idea: "Plain scene here.", narration: "Plain words.", facts: { title: "Plain" }, skills: [] }] };
    const out = await attachPictures(contentOf(plan), { tourId: "t", snapshotId: "s", apiFetch: async () => ({ ok: true, data: { id: ID } }) });
    expect(validateTour(out.content).ok).toBe(true);
  });
});