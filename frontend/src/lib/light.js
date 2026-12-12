// Lighting looks for the camera picture. Each is a few soft overlays and a small change of brightness, contrast and colour,
// drawn over the picture with CSS, so nothing is changed in the recording: a look can be chosen, changed or removed at any
// time, and the player, the public page and the video export all show it.
//
// The looks follow the lighting styles in the free "Relight video with AI" prompts at promptsingh.com/prompts/relight-video-with-ai.
// That page describes AI relighting of an uploaded video with a paid service; here the same styles are done on the device, as overlays.
// A look cannot light only the person (that needs to know where the person is), so the overlays light the whole picture. The two
// looks on that page that need an outline of the person (a thin rim light, a golden silhouette) are done at recording time instead,
// with the background blur's person finder (see blur.js).
import { LIGHT_IDS } from "../../../shared/tour-schema.js";
import { faceFilter, normalizeLook } from "./look.js";

const BLEND = { multiply: "multiply", screen: "screen", overlay: "overlay", soft: "soft-light" };

export const LIGHTS = [
  {
    id: "window",
    name: "Window blinds",
    hint: "Warm late-afternoon sun through blinds from the left, with striped shadows.",
    adjust: { brightness: 96, contrast: 110, saturation: 108 },
    layers: [
      { background: "linear-gradient(90deg, rgba(255,176,90,.42), rgba(255,176,90,.06))", blend: BLEND.overlay },
      { background: "repeating-linear-gradient(112deg, rgba(0,0,0,0) 0 7%, rgba(0,0,0,.58) 7% 15%)", blend: BLEND.multiply, mask: "linear-gradient(90deg, #000 0%, #000 55%, transparent 100%)" },
    ],
  },
  {
    id: "warm",
    name: "Moody warm light",
    hint: "A single warm lamp from the left, deep soft shadow on the right half, the room falling dark.",
    adjust: { brightness: 88, contrast: 120, saturation: 106 },
    layers: [
      { background: "radial-gradient(ellipse at 0% 40%, rgba(255,150,50,.6), rgba(255,150,50,0) 68%)", blend: BLEND.screen },
      { background: "linear-gradient(90deg, rgba(0,0,0,0) 25%, rgba(0,0,0,.62) 100%)", blend: BLEND.multiply },
    ],
  },
  {
    id: "neon",
    name: "Red and blue neon",
    hint: "Strong red light from the left and deep blue from the right, mixing in the middle.",
    adjust: { brightness: 78, contrast: 122, saturation: 112 },
    layers: [
      { background: "radial-gradient(ellipse at 0% 50%, rgba(255,30,70,.72), rgba(255,30,70,0) 72%)", blend: BLEND.screen },
      { background: "radial-gradient(ellipse at 100% 50%, rgba(40,100,255,.72), rgba(40,100,255,0) 72%)", blend: BLEND.screen },
    ],
  },
  {
    id: "night",
    name: "Blue night",
    hint: "Cold blue moonlight from a window on the right, a low-key night mood with a light haze.",
    adjust: { brightness: 86, contrast: 108, saturation: 82 },
    layers: [
      { background: "rgba(25,50,140,.55)", blend: BLEND.multiply },
      { background: "radial-gradient(ellipse at 95% 8%, rgba(170,200,255,.5), rgba(170,200,255,0) 62%)", blend: BLEND.screen },
    ],
  },
  {
    id: "green",
    name: "Neon green sign",
    hint: "A glowing green sign behind and to the side, a gentle green fill, deep shadows at the edges.",
    adjust: { brightness: 82, contrast: 112, saturation: 106 },
    layers: [
      { background: "radial-gradient(ellipse at 88% 24%, rgba(70,255,130,.62), rgba(70,255,130,0) 66%)", blend: BLEND.screen },
      { background: "rgba(40,255,120,.10)", blend: BLEND.screen },
      { background: "radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 45%, rgba(0,0,0,.5) 100%)", blend: BLEND.multiply },
    ],
  },
  {
    id: "golden",
    name: "Golden backlight",
    hint: "A very bright golden light from behind and above, with a warm haze over the picture.",
    adjust: { brightness: 90, contrast: 118, saturation: 112 },
    layers: [
      { background: "radial-gradient(ellipse at 50% -8%, rgba(255,205,100,.8), rgba(255,205,100,0) 76%)", blend: BLEND.screen },
      { background: "rgba(255,170,60,.22)", blend: BLEND.overlay },
    ],
  },
];

// The list and the stored names must agree, or a saved tour could name a look that nothing draws.
if (LIGHTS.map((light) => light.id).join() !== LIGHT_IDS.join()) throw new Error("light.js and LIGHT_IDS in the tour schema do not match.");

/** The look a layout names, or null. */
export const lightOf = (layout) => LIGHTS.find((light) => light.id === layout?.light) ?? null;

/** A layout with the lighting look set; "none" (or an unknown name) takes it away, so nothing stale is stored. */
export function withLight(layout, id) {
  const { light: _old, ...rest } = layout;
  return LIGHTS.some((light) => light.id === id) ? { ...rest, light: id } : rest;
}

/**
 * The CSS filter for the camera look together with the look's own small change. The two multiply, so a person who
 * made the picture brighter still has it brighter under a lighting look.
 */
export function faceFilterFor(layout) {
  const light = lightOf(layout);
  if (!light) return faceFilter(layout?.look);
  const look = normalizeLook(layout?.look);
  const part = (name) => Math.round((look[name] * light.adjust[name]) / 100);
  return `brightness(${part("brightness")}%) contrast(${part("contrast")}%) saturate(${part("saturation")}%)`;
}

/** Inline styles for each overlay of the layout's lighting look, in drawing order (none when there is no look). */
export function lightLayers(layout) {
  const light = lightOf(layout);
  if (!light) return [];
  return light.layers.map((layer) => ({
    background: layer.background,
    mixBlendMode: layer.blend,
    ...(layer.mask ? { WebkitMaskImage: layer.mask, maskImage: layer.mask } : {}),
  }));
}
