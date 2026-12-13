// Motion on layers (task 43): how a picture or a line of text comes in and goes out. Everything here is a pure function of time,
// so the player, the editor's preview and the video export (which asks for one exact moment at a time) draw the same picture.
// A layer says what it wants as words and numbers (`animate`); this file turns them into a position, size, turn, blur and clip.
import { CAMERA_LIMITS, MOTION_LIMITS } from "../../../shared/tour-schema.js";

export const DEFAULT_MOTION_MS = 600;
const clamp01 = (value) => Math.min(Math.max(value, 0), 1);

/** Easing curves: a progress from 0 to 1 in, a progress from 0 to 1 out (back and spring may go past 1 on the way). */
export const EASES = {
  linear: (p) => p,
  out: (p) => 1 - (1 - p) ** 3,
  inout: (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
  back: (p) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
  },
  spring: (p) => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - Math.cos(p * 4.5 * Math.PI) * Math.exp(-p * 6)),
};

/**
 * What an entrance looks like at `p` (0 just before it starts, 1 when it has finished). The same shapes run backwards for an exit.
 * `e` is the eased progress. Offsets are in percent of the layer's own size, so they look the same at any stage size.
 */
function shape(preset, e, p) {
  const gone = 1 - e;
  switch (preset) {
    case "fade":
      return { opacity: clamp01(p) };
    case "slide-up":
      return { opacity: clamp01(p * 2), y: gone * 40 };
    case "slide-down":
      return { opacity: clamp01(p * 2), y: -gone * 40 };
    case "slide-left":
      return { opacity: clamp01(p * 2), x: gone * 60 };
    case "slide-right":
      return { opacity: clamp01(p * 2), x: -gone * 60 };
    case "zoom":
      return { opacity: clamp01(p * 2), scale: 0.6 + 0.4 * e };
    case "pop":
      return { opacity: clamp01(p * 4), scale: Math.max(e, 0) };
    case "spin":
      return { opacity: clamp01(p * 2), rotate: -90 * gone, scale: 0.5 + 0.5 * e };
    case "blur":
      return { opacity: clamp01(p * 1.5), blur: 14 * (1 - clamp01(p)) };
    case "wipe":
      return { clipRight: 100 * (1 - clamp01(e)) };
    default:
      return {};
  }
}

const NEUTRAL = { opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, blur: 0, clipRight: 0, reveal: 1, drift: null };

/**
 * The look of one layer at time `ms`. `from` and `to` are when the layer shows (its start and end, or the scene's); with no
 * `animate` the layer is as it is. Returns { opacity, x, y, scale, rotate, blur, clipRight, reveal } where `reveal` is the
 * share (0 to 1) of a text's words or letters that have appeared.
 */
export function layerMotion(layer, ms, from, to) {
  const a = layer.animate;
  if (!a || (!a.in && !a.out && !a.text && !a.drift)) return { ...NEUTRAL };
  const duration = Math.min(Math.max(a.ms ?? DEFAULT_MOTION_MS, MOTION_LIMITS.minMs), MOTION_LIMITS.maxMs);
  const ease = EASES[a.ease ?? "out"] ?? EASES.out;
  const out = { ...NEUTRAL };
  const apply = (parts) => {
    if (parts.opacity !== undefined) out.opacity *= parts.opacity;
    out.x += parts.x ?? 0;
    out.y += parts.y ?? 0;
    if (parts.scale !== undefined) out.scale *= parts.scale;
    out.rotate += parts.rotate ?? 0;
    out.blur = Math.max(out.blur, parts.blur ?? 0);
    out.clipRight = Math.max(out.clipRight, parts.clipRight ?? 0);
  };
  if (a.in) {
    const p = clamp01((ms - from) / duration);
    if (p < 1) apply(shape(a.in, ease(p), p));
  }
  if (a.out && Number.isFinite(to)) {
    const p = clamp01((to - ms) / duration);
    if (p < 1) apply(shape(a.out, ease(p), p));
  }
  if (a.text) {
    // Words or letters appear one after another across the entrance, so a longer line takes the same time as a short one.
    out.reveal = clamp01((ms - from) / (duration * 1.5));
  }
  if (a.drift && Number.isFinite(to) && to > from) {
    // A slow move for as long as the layer shows: the size and the place go from where they start to where they end.
    const e = EASES.inout(clamp01((ms - from) / (to - from)));
    const d = a.drift;
    out.drift = { scale: (d.from + (d.to - d.from) * e) / 100, x: (d.x ?? 0) * e || 0, y: (d.y ?? 0) * e || 0 };
  } else if (a.drift) {
    out.drift = { scale: a.drift.from / 100, x: 0, y: 0 };
  }
  out.opacity = clamp01(out.opacity);
  return out;
}

/** How much of `text` shows when `reveal` of it has appeared, by whole words or by letters. */
export function revealedText(text, reveal, by) {
  if (!by || reveal >= 1) return text;
  if (by === "letter") return text.slice(0, Math.floor(text.length * reveal));
  const words = text.split(" ");
  return words.slice(0, Math.floor(words.length * reveal)).join(" ");
}

/** The CSS for a look: only transform, opacity, filter and clip-path, which the browser can draw for any time. */
export function motionStyle(look) {
  const style = {};
  if (look.opacity !== 1) style.opacity = look.opacity;
  const parts = [];
  if (look.x || look.y) parts.push(`translate(${look.x}%, ${look.y}%)`);
  if (look.rotate) parts.push(`rotate(${look.rotate}deg)`);
  if (look.scale !== 1) parts.push(`scale(${look.scale})`);
  if (parts.length) style.transform = parts.join(" ");
  if (look.blur) style.filter = `blur(${look.blur}px)`;
  if (look.clipRight) style.clipPath = `inset(0 ${look.clipRight}% 0 0)`;
  return style;
}

/** The CSS for a layer's slow drift, put on what is inside the layer (the picture or the text), so the layer's own box stays put. */
export function driftStyle(look) {
  if (!look?.drift) return undefined;
  const { scale, x, y } = look.drift;
  return { transform: `translate(${x}%, ${y}%) scale(${scale})`, transformOrigin: "center" };
}
/**
 * A move of the whole scene picture over the scene. Returns { scale, x, y } (x and y in percent of the stage), or null for none.
 * Pans zoom in a little first, by the amount, so the edge of the picture never shows.
 */
export function cameraLook(camera, ms, from, to) {
  if (!camera?.move) return null;
  const amount = camera.amount ?? CAMERA_LIMITS.defaultAmount;
  const e = Number.isFinite(to) && to > from ? EASES.inout(clamp01((ms - from) / (to - from))) : 0;
  const room = amount / 2;
  const grown = 1 + amount / 100;
  switch (camera.move) {
    case "push-in":
      return { scale: 1 + (amount / 100) * e, x: 0, y: 0 };
    case "pull-out":
      return { scale: grown - (amount / 100) * e, x: 0, y: 0 };
    case "pan-left":
      return { scale: grown, x: room - amount * e, y: 0 };
    case "pan-right":
      return { scale: grown, x: -room + amount * e, y: 0 };
    case "pan-up":
      return { scale: grown, x: 0, y: room - amount * e };
    case "pan-down":
      return { scale: grown, x: 0, y: -room + amount * e };
    default:
      return null;
  }
}
export function cameraStyle(look) {
  if (!look) return null;
  return { transform: `translate(${look.x}%, ${look.y}%) scale(${look.scale})`, transformOrigin: "center" };
}
export const CAMERA_CHOICES = [
  { id: "", label: "None" },
  { id: "push-in", label: "Slow push in" },
  { id: "pull-out", label: "Slow pull out" },
  { id: "pan-left", label: "Pan left" },
  { id: "pan-right", label: "Pan right" },
  { id: "pan-up", label: "Pan up" },
  { id: "pan-down", label: "Pan down" },
];
/** The ready-made looks the pickers offer, in the order people expect. */
export const MOTION_CHOICES = [
  { id: "", label: "None" },
  { id: "fade", label: "Fade" },
  { id: "slide-up", label: "Slide up" },
  { id: "slide-down", label: "Slide down" },
  { id: "slide-left", label: "Slide from the right" },
  { id: "slide-right", label: "Slide from the left" },
  { id: "zoom", label: "Zoom" },
  { id: "pop", label: "Pop" },
  { id: "spin", label: "Spin" },
  { id: "blur", label: "Blur" },
  { id: "wipe", label: "Wipe" },
];
export const EASE_CHOICES = [
  { id: "out", label: "Smooth stop" },
  { id: "inout", label: "Smooth start and stop" },
  { id: "linear", label: "Even" },
  { id: "back", label: "Overshoot" },
  { id: "spring", label: "Spring" },
];