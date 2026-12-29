// A copy of checkStyleRequest in shared/styles.js: the deployed API is built from backend/ alone, so it cannot import shared/. A test
// (backend/test/style-request.test.js) keeps the two answering the same.
const STYLE_IDS = ["minimal", "cinematic", "editorial", "swiss", "retro", "playful"];
const DIRECTION = { min: 20, max: 600 };

/** @returns {{ok: true, request: null | {id: string, direction?: string}} | {ok: false, message: string}} */
export function checkStyleRequest(value) {
  if (value === undefined || value === null) return { ok: true, request: null };
  if (typeof value !== "object" || Array.isArray(value)) return { ok: false, message: "The style must be an object." };
  for (const key of Object.keys(value)) if (!["id", "direction"].includes(key)) return { ok: false, message: `Unknown style property "${key}".` };
  if (value.id === "auto" || STYLE_IDS.includes(value.id)) return value.direction === undefined ? { ok: true, request: { id: value.id } } : { ok: false, message: "Only a custom style has a written direction." };
  if (value.id === "custom") {
    const direction = typeof value.direction === "string" ? value.direction.replace(/\s+/g, " ").trim() : "";
    if (direction.length < DIRECTION.min || direction.length > DIRECTION.max) return { ok: false, message: `Describe the look you want in ${DIRECTION.min} to ${DIRECTION.max} characters.` };
    return { ok: true, request: { id: "custom", direction } };
  }
  return { ok: false, message: `The style must be one of: auto, ${STYLE_IDS.join(", ")}, custom.` };
}
