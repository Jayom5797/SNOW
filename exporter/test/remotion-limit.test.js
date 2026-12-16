import { describe, expect, it } from "vitest";
import { renderLimit } from "../src/remotion.mjs";

describe("renderLimit", () => {
  it("allows the longest video when nothing slow is asked for", () => {
    expect(renderLimit({})).toEqual({ ms: 120_000, because: null });
    expect(renderLimit(undefined).ms).toBe(120_000);
  });
  it("shortens it for a moving backdrop and film grain, which were measured slower", () => {
    for (const fx of [{ backdrop: "aurora" }, { backdrop: "grid" }, { backdrop: "particles" }, { grain: true }]) expect(renderLimit(fx).ms).toBe(45_000);
  });
  it("does not shorten it for the effects that measured as free", () => {
    for (const fx of [{ glow: true }, { leaks: true }, { vignette: true }, { breathe: true }]) expect(renderLimit(fx).ms).toBe(120_000);
  });
  it("shortens it most for motion blur, which draws each frame several times", () => {
    expect(renderLimit({ motion_blur: "light" }).ms).toBe(30_000);
    expect(renderLimit({ motion_blur: "light", backdrop: "grid" }).ms).toBe(18_000);
    expect(renderLimit({ motion_blur: "strong" }).ms).toBe(10_000);
  });
});

describe("the depth backdrop", () => {
  it("is not a heavy effect, so a plan video keeps the long limit", () => {
    expect(renderLimit({ backdrop: "depth", hud: true })).toEqual({ ms: 120_000, because: null });
    expect(renderLimit({ backdrop: "aurora" }).ms).toBe(45_000);
    expect(renderLimit({ backdrop: "depth", grain: true }).ms).toBe(45_000);
  });
});
