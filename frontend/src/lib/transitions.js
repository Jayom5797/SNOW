import { TRANSITION_LIMITS, TRANSITION_TYPES } from "../../../shared/tour-schema.js";

// How a scene comes in when the one before it ends. The tour stores a name and a length (shared/tour-schema.js); this turns them into
// what the player draws. The player shows the new scene arriving (the old one is already gone), which is what a viewer can see in a
// browser. The video export blends the two scenes instead, using ffmpeg, and reads the same name.

export const TRANSITION_LABELS = {
  cut: "Cut (no effect)",
  fade: "Fade in",
  slide: "Slide in",
  zoom: "Zoom in",
  wipe: "Wipe across",
};

export const DEFAULT_TRANSITION = { type: "cut", ms: TRANSITION_LIMITS.defaultMs };

/** What the tour says, with any missing part filled in. A tour with no setting cuts. */
export function transitionOf(content) {
  const value = content?.transition;
  if (!value || !TRANSITION_TYPES.includes(value.type)) return DEFAULT_TRANSITION;
  return { type: value.type, ms: Number.isInteger(value.ms) ? value.ms : TRANSITION_LIMITS.defaultMs };
}

/** Frames for the Web Animations API, or null when nothing should move. */
export function enterKeyframes(type) {
  switch (type) {
    case "fade":
      return [{ opacity: 0 }, { opacity: 1 }];
    case "slide":
      return [
        { opacity: 0, transform: "translateX(6%)" },
        { opacity: 1, transform: "translateX(0)" },
      ];
    case "zoom":
      return [
        { opacity: 0, transform: "scale(0.92)" },
        { opacity: 1, transform: "scale(1)" },
      ];
    case "wipe":
      return [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }];
    default:
      return null;
  }
}

/**
 * Settings after a change in the studio. "cut" is stored as no setting at all, so a tour that never uses transitions stays as it was
 * and old published versions are unchanged.
 */
export function withTransition(content, type, ms) {
  const { transition: _old, ...rest } = content;
  if (!type || type === "cut") return rest;
  const length = Math.min(Math.max(Math.round(ms ?? TRANSITION_LIMITS.defaultMs), TRANSITION_LIMITS.minMs), TRANSITION_LIMITS.maxMs);
  return { ...rest, transition: { type, ms: length } };
}

/** Runs the entrance on an element. Does nothing for a cut, for people who asked for less motion, or where animation is missing. */
export function playEnter(element, transition, { reduced = false } = {}) {
  if (!element || reduced || typeof element.animate !== "function") return null;
  const frames = enterKeyframes(transition?.type);
  if (!frames) return null;
  return element.animate(frames, { duration: transition.ms ?? TRANSITION_LIMITS.defaultMs, easing: "ease-out", fill: "none" });
}

export const CAPTION_LABELS = { plain: "Plain (the spoken word is lit)", pop: "Pop (the spoken word grows)", karaoke: "Karaoke (words stay lit once spoken)", bold: "Bold (large, underlined word)" };

/** The caption style after a change in the studio. "plain" is stored as nothing, like a cut. */
export function withCaptionStyle(content, style) {
  const { caption_style: _old, ...rest } = content;
  return !style || style === "plain" ? rest : { ...rest, caption_style: style };
}
