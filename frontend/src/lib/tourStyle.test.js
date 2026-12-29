import { describe, expect, it } from "vitest";
import { styleNote, styleOfTour, withStyle } from "./tourStyle.js";
import { placeholderContent, outlineFromProposal } from "./outline.js";
import { validateTour } from "../../../shared/tour-schema.js";
import { tourSettingsFor } from "../../../shared/storyboard.js";

const base = { schema: 2, scenes: [], fx: { vignette: true, glow: true, hud: true, backdrop: "depth", breathe: true } };

describe("withStyle", () => {
  it("stores the choice as the creator's", () => {
    expect(withStyle({ schema: 2, scenes: [] }, "swiss").style).toEqual({ id: "swiss", chosen_by: "creator" });
  });
  it("switches off the cinematic-only effects when leaving Cinematic Tech and keeps the rest", () => {
    const next = withStyle(base, "editorial");
    expect(next.fx).toEqual({ vignette: true, breathe: true });
  });
  it("leaves the effects alone for Cinematic Tech", () => {
    expect(withStyle(base, "cinematic").fx).toEqual(base.fx);
  });
  it("removes an fx block that ends up empty", () => {
    expect(withStyle({ schema: 2, scenes: [], fx: { hud: true, backdrop: "depth" } }, "retro").fx).toBeUndefined();
  });
  it("ignores an unknown id and does not change the input", () => {
    expect(withStyle(base, "neon")).toBe(base);
    withStyle(base, "playful");
    expect(base.fx.hud).toBe(true);
  });
  it("makes content the schema accepts", () => {
    expect(validateTour(withStyle(base, "playful")).ok).toBe(true);
  });
});

describe("styleOfTour and styleNote", () => {
  it("defaults to Cinematic Tech", () => {
    expect(styleOfTour({ schema: 2, scenes: [] }).id).toBe("cinematic");
    expect(styleNote({})).toMatch(/default/);
  });
  it("says who chose", () => {
    expect(styleNote({ style: { id: "swiss", chosen_by: "auto", why: "It is about structure." } })).toBe("Chosen by the helper. It is about structure.");
    expect(styleNote({ style: { id: "swiss", chosen_by: "creator" } })).toBe("Chosen by you.");
  });
});

describe("a created video gets its style", () => {
  const outline = { title: "T", look: "calm", style: { id: "editorial", chosen_by: "auto", why: "A story." }, scenes: [{ layout: "title", seconds: 4, purpose: "Say the name." }, { layout: "statement", seconds: 4, purpose: "Say the idea." }, { layout: "end", seconds: 4, purpose: "Close the video." }] };
  it("puts the style on the tour and drops the cinematic effects", () => {
    const content = placeholderContent(outline);
    expect(content.style).toEqual(outline.style);
    expect(content.fx).toEqual({ breathe: true, clean_boxes: true });
    expect(validateTour(content).ok).toBe(true);
  });
  it("keeps the old effects for Cinematic Tech and for no style", () => {
    expect(placeholderContent({ ...outline, style: { id: "cinematic" } }).fx.hud).toBe(true);
    expect(placeholderContent({ ...outline, style: undefined }).fx.hud).toBe(true);
    expect(tourSettingsFor("lively").fx.backdrop).toBe("depth");
  });
  it("keeps the style when the helper's outline needs repair", () => {
    expect(outlineFromProposal({ title: "x", scenes: [{ layout: "title", seconds: 4, purpose: "" }], style: { id: "swiss" } }).style).toEqual({ id: "swiss" });
  });
});
