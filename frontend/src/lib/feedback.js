// Notes that viewers pin to a moment of a published tour. Pure helpers; the database rules are in
// migrations/20261212200000_create_feedback_pins.sql.

export const NOTE_MAX = 500;
export const NAME_MAX = 60;

const MESSAGES = {
  slow_down: "Too many notes were sent just now. Try again in a minute.",
  too_many_pins: "This tour already has all the notes it can hold.",
  tour_not_found: "This tour is no longer shared, so the note could not be sent.",
  scene_not_found: "That scene isn't in the version you are watching.",
  bad_body: `Write between 1 and ${NOTE_MAX} characters.`,
  bad_name: `A name can have at most ${NAME_MAX} characters.`,
  bad_time: "That moment can't be pinned.",
};

/** A sentence for what went wrong, from the error the database function raised. */
export function pinErrorMessage(error) {
  const text = String(error?.message ?? error ?? "");
  const code = Object.keys(MESSAGES).find((key) => text.includes(key));
  return code ? MESSAGES[code] : "The note couldn't be sent. Check your connection and try again.";
}

/** Trimmed and checked the way the database will check it, so the form can say so before sending. */
export function checkNote(body, name) {
  const text = String(body ?? "").trim();
  const who = String(name ?? "").trim();
  if (text.length < 1) return { ok: false, message: "Write a note first." };
  if (text.length > NOTE_MAX) return { ok: false, message: MESSAGES.bad_body };
  if (who.length > NAME_MAX) return { ok: false, message: MESSAGES.bad_name };
  return { ok: true, body: text, name: who || null };
}

/** Open notes for one scene with where each sits along that scene's length, as a percentage for a marker. */
export function markersFor(pins, sceneKey, totalMs) {
  if (!totalMs || totalMs <= 0) return [];
  return pins
    .filter((pin) => pin.scene_key === sceneKey && !pin.resolved_at)
    .map((pin) => ({ id: pin.id, atMs: pin.at_ms, body: pin.body, percent: Math.min(100, Math.max(0, (pin.at_ms / totalMs) * 100)) }));
}

/** Pins in the order the owner reads them: open first, newest first within each group. */
export function sortPins(pins) {
  return [...pins].sort((a, b) => Number(Boolean(a.resolved_at)) - Number(Boolean(b.resolved_at)) || String(b.created_at).localeCompare(String(a.created_at)));
}

export const openCount = (pins) => pins.filter((pin) => !pin.resolved_at).length;
