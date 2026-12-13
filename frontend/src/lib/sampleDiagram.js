import { SAMPLE_DIAGRAM_PREFIX } from "../../../shared/publish-checks.js";
import { TOUR_LIMITS } from "../../../shared/tour-schema.js";

// A sample diagram for a scene that has none yet, so a new person can see how boxes, lines and highlights work before drawing their
// own. It is a plain four step flow with no code behind it, and it says so in its name: it is NOT about the person's code, so the
// publish checks warn while a tour still uses it (see shared/publish-checks.js).

export const SAMPLE_DIAGRAM_NAME = `${SAMPLE_DIAGRAM_PREFIX} (replace with your own)`;

export function sampleDiagram() {
  const labels = ["Input", "Processing", "Storage", "Output"];
  const nodes = labels.map((label, i) => ({ key: `node-${i + 1}`, label, x: i * 260, y: i % 2 === 0 ? 0 : 90, references: [] }));
  const edges = nodes.slice(1).map((node, i) => ({ key: `edge-${i + 1}`, from: nodes[i].key, to: node.key, label: "" }));
  return { nodes, edges };
}

/** Is this the sample diagram, by its name? Used by the publish check. */
export const isSampleName = (name) => String(name ?? "").startsWith(SAMPLE_DIAGRAM_PREFIX);

export const sampleNameFits = SAMPLE_DIAGRAM_NAME.length <= TOUR_LIMITS.diagramNameLength;
