// The names the illustration part of the design kit (video/src/kit/illustration.tsx) knows. They live here, as plain data, so that the
// checker (shared/scene-code.js) can tell a scene writer that a prop, a backdrop or a material does not exist before anything is drawn,
// and so that the text the writer is shown can list them. A test keeps this list equal to what illustration.tsx really draws.

/** Flat, hand-drawn props, each on a 100 by 100 grid and coloured from the film's own palette. */
export const PROP_NAMES = [
  "sun", "moon", "star", "cloud", "wave", "hill", "mountain", "tree", "flower", "bee",
  "bird", "fish", "boat", "lantern", "house", "castle", "book", "flame", "gear", "key",
  "lock", "bulb", "heart", "rocket", "drop", "leaf", "shield", "bell", "mail", "magnifier",
  "flag", "person", "island", "lighthouse", "ghost", "cube", "pin",
];

/** Backdrops that fill the whole stage (used under `<Stage background="none">`). */
export const BACKDROP_KINDS = ["paper", "blueprint", "halftone", "sky", "night", "water", "sunburst", "mist", "stripes", "dusk"];

/** Materials: a way of drawing everything inside, like a pencil that boils or a layer of cut paper. For illustrations, never for text. */
export const MATERIAL_KINDS = ["boil", "wobble", "ink", "grain", "cutout", "neon", "riso"];
