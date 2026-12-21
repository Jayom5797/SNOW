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
  flip: "Flip",
  cube: "Turn like a cube",
  iris: "Iris (a circle opens)",
  clock: "Clock wipe",
  push: "Push",
  blur: "Blur in",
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
    case "flip":
      return [{ opacity: 0, transform: "perspective(1200px) rotateY(-70deg)" }, { opacity: 1, transform: "perspective(1200px) rotateY(0)" }];
    case "cube":
      return [{ opacity: 0, transform: "perspective(1200px) translateX(18%) rotateY(-35deg) scale(0.9)" }, { opacity: 1, transform: "perspective(1200px) translateX(0) rotateY(0) scale(1)" }];
    case "iris":
      return [{ clipPath: "circle(0% at 50% 50%)" }, { clipPath: "circle(75% at 50% 50%)" }];
    case "clock":
      return [{ opacity: 0, clipPath: "inset(0 50% 50% 0)" }, { opacity: 1, clipPath: "inset(0 0 0 0)" }];
    case "push":
      return [{ transform: "translateX(100%)" }, { transform: "translateX(0)" }];
    case "blur":
      return [{ opacity: 0, filter: "blur(18px)", transform: "scale(1.04)" }, { opacity: 1, filter: "blur(0)", transform: "scale(1)" }];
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

export const FX_LABELS = {
  backdrop: { "": "Plain", aurora: "Aurora (slow colour clouds)", grid: "Grid (a moving grid)", particles: "Particles (drifting dots)", sea: "Night sea (moon, ghost ship, waves)", depth: "Depth (faint grid, two slow glows)" },
  accent: { "": "Cyan (the default)", lantern: "Lantern (amber and ghost green)", ghost: "Ghost green", blood: "Blood red" },
  flags: { vignette: "Darker corners", grain: "Film grain", glow: "Glow on what is being discussed", leaks: "Light sweep between scenes", breathe: "Slow push-in on every scene", clean_boxes: "Diagram boxes show only their name", hud: "Monitor frame: name, scene count, progress" },
  motion_blur: { "": "Off", light: "Light (a little slower to export)", strong: "Strong (much slower to export)" },
};

/** The tour's effects, with anything missing left out. */
export function fxOf(content) {
  return content?.fx && typeof content.fx === "object" ? content.fx : {};
}

/** The tour after one effect changes. An effect that is off is stored as nothing, and no effects at all leaves no `fx`. */
export function withFx(content, name, value) {
  const next = { ...fxOf(content) };
  if (value === undefined || value === null || value === "" || value === false) delete next[name];
  else next[name] = value;
  const { fx: _old, ...rest } = content;
  return Object.keys(next).length ? { ...rest, fx: next } : rest;
}