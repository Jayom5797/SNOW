// Changing the visual style of a tour in the editor. Pure: the studio calls it through the draft's own edit, so Undo works.
import { DEFAULT_STYLE_ID, STYLES, resolveStyle } from "../../../shared/styles.js";

// Finishing effects that paint over a style's own backdrop and frame. Only Cinematic Tech is made for them.
const CINEMATIC_ONLY = ["hud", "glow", "leaks"];

/** The style a tour is drawn in (a tour with none is Cinematic Tech), or null if the stored one is not valid. */
export const styleOfTour = (content) => resolveStyle(content?.style);

/**
 * The tour with a built-in style chosen by the creator. Leaving Cinematic Tech also switches off the monitor frame, the depth backdrop,
 * glow and light leaks, which would cover the new style's own frame and backdrop.
 */
export function withStyle(content, id) {
  if (!STYLES[id]) return content;
  const next = { ...content, style: { id, chosen_by: "creator" } };
  if (id !== DEFAULT_STYLE_ID && next.fx) {
    const fx = { ...next.fx };
    for (const key of CINEMATIC_ONLY) delete fx[key];
    if (fx.backdrop === "depth") delete fx.backdrop;
    if (Object.keys(fx).length) next.fx = fx;
    else delete next.fx;
  }
  return next;
}

/** A short line saying how the style was chosen, for the panel. */
export function styleNote(content) {
  const style = content?.style;
  if (!style) return "Cinematic Tech is the default look.";
  if (style.chosen_by === "auto") return `Chosen by the helper.${style.why ? ` ${style.why}` : ""}`;
  return style.id === "custom" ? "Described by you." : "Chosen by you.";
}
