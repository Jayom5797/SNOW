// Ready-made text layouts for a scene: a title slide, an end card, a caption pill. A template only
// adds ordinary text layers (nothing special is stored), so everything in it can be edited, moved
// or deleted afterwards. Positions are tenths of a percent of the stage.
import { TOUR_LIMITS, nextKey } from "../../../shared/tour-schema.js";

export const TEMPLATES = [
  {
    id: "title",
    name: "Title slide",
    about: "A big title with a line under it.",
    layers: [
      { text: "Your title", size: "large", style: "plain", align: "center", x: 1000, y: 3300, w: 8000 },
      { text: "A line that says what this is about", size: "medium", style: "plain", align: "center", x: 1500, y: 5400, w: 7000, opacity: 80 },
    ],
  },
  {
    id: "end",
    name: "End card",
    about: "The name, one line, and where to go next.",
    layers: [
      { text: "Project name", size: "large", style: "plain", align: "center", x: 1000, y: 2800, w: 8000 },
      { text: "One sentence on what it does", size: "medium", style: "plain", align: "center", x: 1500, y: 4600, w: 7000, opacity: 80 },
      { text: "github.com/you/project", size: "small", style: "pill", align: "center", x: 3000, y: 6400, w: 4000 },
    ],
  },
  {
    id: "caption",
    name: "Caption pill",
    about: "A short line near the bottom, over the diagram.",
    layers: [{ text: "What to notice here", size: "medium", style: "pill", align: "center", x: 2000, y: 8200, w: 6000 }],
  },
];

/**
 * Adds a template's text layers to a scene. Nothing is added when they would not all fit.
 * @returns {{scene: object, keys: string[], reason?: string}}
 */
export function applyTemplate(scene, id) {
  const template = TEMPLATES.find((item) => item.id === id);
  if (!template) return { scene, keys: [], reason: "That template does not exist." };
  const layers = scene.layers ?? [];
  if (layers.length + template.layers.length > TOUR_LIMITS.maxLayers) {
    return { scene, keys: [], reason: `A scene can have at most ${TOUR_LIMITS.maxLayers} layers, and "${template.name}" needs ${template.layers.length} more.` };
  }
  const taken = layers.map((layer) => layer.key);
  const added = template.layers.map((layer) => {
    const key = nextKey("layer", taken);
    taken.push(key);
    const { align, ...rest } = layer;
    return { key, kind: "text", ...rest, ...(align && align !== "left" ? { align } : {}) };
  });
  return { scene: { ...scene, layers: [...layers, ...added] }, keys: added.map((layer) => layer.key) };
}
