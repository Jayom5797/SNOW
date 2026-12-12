// The camera look: a few adjustments to how the presenter's picture is shown. Pure, so it can be tested on its own.
import { LOOK_RANGE } from "../../../shared/tour-schema.js";

export const NEUTRAL_LOOK = { brightness: 100, contrast: 100, saturation: 100 };

// Starting points. Each is only a set of the three sliders, so a person can nudge one and still understand what it does.
export const LOOK_PRESETS = [
  { id: "natural", name: "Natural", look: NEUTRAL_LOOK },
  { id: "brighter", name: "Brighter, for a dim room", look: { brightness: 114, contrast: 104, saturation: 104 } },
  { id: "punchy", name: "Punchy colour", look: { brightness: 106, contrast: 112, saturation: 122 } },
  { id: "soft", name: "Soft and calm", look: { brightness: 108, contrast: 92, saturation: 94 } },
];

const clamp = (value) => Math.min(Math.max(Math.round(Number(value) || 100), LOOK_RANGE.min), LOOK_RANGE.max);

/** The three settings, each held inside the allowed range, with 100 for any that is missing. */
export function normalizeLook(look) {
  return { brightness: clamp(look?.brightness ?? 100), contrast: clamp(look?.contrast ?? 100), saturation: clamp(look?.saturation ?? 100) };
}

/** True when the look changes nothing. */
export const isNeutral = (look) => {
  const value = normalizeLook(look);
  return value.brightness === 100 && value.contrast === 100 && value.saturation === 100;
};

/** The CSS filter for a look, or undefined for no look at all. */
export function faceFilter(look) {
  if (!look || isNeutral(look)) return undefined;
  const value = normalizeLook(look);
  return `brightness(${value.brightness}%) contrast(${value.contrast}%) saturate(${value.saturation}%)`;
}

/** Which preset the settings match, or "custom". */
export function presetOf(look) {
  const value = normalizeLook(look);
  return LOOK_PRESETS.find((preset) => preset.look.brightness === value.brightness && preset.look.contrast === value.contrast && preset.look.saturation === value.saturation)?.id ?? "custom";
}

/** A presenter layout with the look set (a neutral look is stored as no look at all). */
export function withLook(layout, look) {
  const { look: _old, ...rest } = layout;
  return isNeutral(look) ? rest : { ...rest, look: normalizeLook(look) };
}
