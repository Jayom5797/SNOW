// The presenter's pointer, clicks and pen strokes while recording a scene, and how they are
// replayed. Pure code with no browser calls, so the same rules run in the recorder, the player
// and the tests.
//
// A recording's annotations are { v: 1, events: [...] }, with times in milliseconds from the
// start of the recording and positions as whole numbers from 0 to 10000, the fraction of the
// stage's width and height (so they replay correctly at any size):
//   ["m", t, x, y]                         the pointer moved
//   ["c", t, x, y]                         a click
//   ["s", t, color, [[dt, x, y], ...]]     a pen stroke that began at t; each point is dt later

export const SCALE = 10000;
export const LIMITS = { maxEvents: 20000, maxStrokePoints: 1500, moveEveryMs: 50, minMove: 20 };
export const PEN_COLORS = [
  { name: "Orange", value: "#ff9a3d" },
  { name: "Yellow", value: "#ffd23d" },
  { name: "Blue", value: "#4cc9f0" },
  { name: "Red", value: "#ff5d73" },
];
// How long things stay visible while replaying.
export const SHOW = { pointerMs: 1500, clickMs: 700, strokeHoldMs: 3500, strokeFadeMs: 1000 };

const clampScale = (fraction) => Math.max(0, Math.min(SCALE, Math.round(fraction * SCALE)));

/** Collects events while recording. Positions go in as fractions (0 to 1) of the stage. */
export function createAnnotationRecorder() {
  const events = [];
  let lastMove = { t: -Infinity, x: -1, y: -1 };
  let stroke = null;
  const room = () => events.length < LIMITS.maxEvents;

  return {
    move(t, fx, fy) {
      const x = clampScale(fx);
      const y = clampScale(fy);
      if (!room() || t - lastMove.t < LIMITS.moveEveryMs) return;
      if (Math.abs(x - lastMove.x) < LIMITS.minMove && Math.abs(y - lastMove.y) < LIMITS.minMove) return;
      lastMove = { t, x, y };
      events.push(["m", Math.round(t), x, y]);
    },
    click(t, fx, fy) {
      if (room()) events.push(["c", Math.round(t), clampScale(fx), clampScale(fy)]);
    },
    startStroke(t, color, fx, fy) {
      if (!room()) return;
      stroke = ["s", Math.round(t), color, [[0, clampScale(fx), clampScale(fy)]]];
      events.push(stroke);
    },
    extendStroke(t, fx, fy) {
      if (!stroke || stroke[3].length >= LIMITS.maxStrokePoints) return;
      const last = stroke[3][stroke[3].length - 1];
      const dt = Math.round(t) - stroke[1];
      const x = clampScale(fx);
      const y = clampScale(fy);
      if (Math.abs(x - last[1]) < 8 && Math.abs(y - last[2]) < 8) return;
      stroke[3].push([dt, x, y]);
    },
    endStroke() {
      stroke = null;
    },
    /** The events so far, for drawing the live view. Do not change them. */
    peek() {
      return events;
    },
    get count() {
      return events.length;
    },
    /** The finished data, or null when nothing was recorded. Events stay in time order. */
    finish() {
      stroke = null;
      if (events.length === 0) return null;
      return { v: 1, events: [...events].sort((a, b) => a[1] - b[1]) };
    },
  };
}

/** Checks data read from storage before drawing it, so a damaged row can't break the player. */
export function sanitizeAnnotations(data) {
  if (!data || data.v !== 1 || !Array.isArray(data.events)) return [];
  const inRange = (value) => Number.isFinite(value) && value >= 0 && value <= SCALE;
  const clean = [];
  for (const event of data.events.slice(0, LIMITS.maxEvents)) {
    if (!Array.isArray(event) || !Number.isFinite(event[1]) || event[1] < 0) continue;
    if ((event[0] === "m" || event[0] === "c") && inRange(event[2]) && inRange(event[3])) clean.push(event);
    else if (event[0] === "s" && typeof event[2] === "string" && /^#[0-9a-f]{6}$/i.test(event[2]) && Array.isArray(event[3])) {
      const points = event[3].filter((point) => Array.isArray(point) && Number.isFinite(point[0]) && point[0] >= 0 && inRange(point[1]) && inRange(point[2])).slice(0, LIMITS.maxStrokePoints);
      if (points.length > 0) clean.push(["s", event[1], event[2], points]);
    }
  }
  return clean.sort((a, b) => a[1] - b[1]);
}

/**
 * What to draw at `ms`: the pointer (if it moved recently), click ripples, and pen strokes.
 * Positions come back as fractions (0 to 1).
 */
export function annotationsAt(events, ms) {
  let pointer = null;
  const clicks = [];
  const strokes = [];
  for (const event of events) {
    if (event[1] > ms) break;
    if (event[0] === "m") {
      pointer = ms - event[1] <= SHOW.pointerMs ? { x: event[2] / SCALE, y: event[3] / SCALE } : null;
    } else if (event[0] === "c") {
      const age = ms - event[1];
      if (age <= SHOW.clickMs) clicks.push({ x: event[2] / SCALE, y: event[3] / SCALE, progress: age / SHOW.clickMs });
    } else if (event[0] === "s") {
      const visible = event[3].filter((point) => event[1] + point[0] <= ms);
      if (visible.length === 0) continue;
      const lastAt = event[1] + visible[visible.length - 1][0];
      const idle = ms - lastAt;
      const fade = idle <= SHOW.strokeHoldMs ? 0 : (idle - SHOW.strokeHoldMs) / SHOW.strokeFadeMs;
      if (fade >= 1) continue;
      strokes.push({ color: event[2], fade, points: visible.map((point) => ({ x: point[1] / SCALE, y: point[2] / SCALE })) });
      // While a stroke is being drawn the pointer is its tip.
      if (idle < SHOW.pointerMs && visible.length < event[3].length) pointer = { x: visible[visible.length - 1][1] / SCALE, y: visible[visible.length - 1][2] / SCALE };
    }
  }
  return { pointer, clicks, strokes };
}
