// The checks run before a tour is published. Pure and dependency free, so the editor runs them
// on screen and a test can run them on fixtures.
//
// `errors` stop publishing: the published tour would be broken. `warnings` are allowed after the
// creator has seen them: the tour works, but something looks unfinished.
//
// Input (all plain data, loaded by the page):
//   content      the draft document ({ scenes, presenter? })
//   pinnedSnapshotId the snapshot the tour's draft is pinned to
//   diagrams     Map id -> { name, snapshot_id, revision, content: { nodes, edges } }
//   recordings   Map id -> { status }
//   transcripts  Set of recording ids that have a transcript
//   files        Map "snapshotId:path" -> { language, line_count }
//   symbols      (optional) Map "snapshotId:path" -> [{ qualified_name, start_line, end_line }]
//   lines        (optional) Map "snapshotId:path" -> the file's lines as text
// With symbols and lines the checks also ask whether the lines are the RIGHT ones: a reference
// that names a symbol should sit where that symbol is, and should not point at blank lines.
export const LONG_RANGE_LINES = 200;
/** The key of the one layer of a scene that is waiting to be built (frontend/src/lib/outline.js uses the same). */
export const BUILDING_LAYER_KEY = "building";
export const isBuildingPlaceholder = (scene) => Array.isArray(scene?.layers) && scene.layers.length === 1 && scene.layers[0]?.key === BUILDING_LAYER_KEY && !scene.composition;
// The studio's "Use a sample diagram" names its diagram with this start (frontend/src/lib/sampleDiagram.js).
export const SAMPLE_DIAGRAM_PREFIX = "Sample diagram";

/** @returns {{ errors: {scene: string|null, message: string}[], warnings: {scene: string|null, message: string}[] }} */
export function checkBeforePublishing({ content, pinnedSnapshotId, diagrams, recordings, transcripts, files, symbols = new Map(), lines = new Map() }) {
  const errors = [];
  const warnings = [];
  const scenes = content?.scenes ?? [];
  if (scenes.length === 0) {
    errors.push({ scene: null, message: "Add at least one scene before publishing." });
    return { errors, warnings };
  }
  const reported = new Set();
  scenes.forEach((scene, index) => {
    const name = scene.title || `Scene ${index + 1}`;
    const diagram = scene.diagram_id ? diagrams.get(scene.diagram_id) : null;
    // A scene the helper has not built (or could not build) is the placeholder "Building this scene...": it would be published and exported as that card.
    if (isBuildingPlaceholder(scene)) errors.push({ scene: name, message: `"${name}" is still the placeholder "Building this scene...", so it was not built. Build it again from the Create page, write it yourself in the editor, or delete it.` });
    if (scene.diagram_id && !diagram) {
      errors.push({ scene: name, message: `"${name}" points at a diagram that no longer exists. Choose another diagram for it.` });
    }
    if (!scene.diagram_id && !(scene.layers ?? []).length && !scene.composition) warnings.push({ scene: name, message: `"${name}" has no diagram, so viewers see an empty stage.` });
    if (diagram) {
      if (diagram.content.nodes.length === 0) warnings.push({ scene: name, message: `The diagram of "${name}" has no nodes.` });
      else if (String(diagram.name ?? "").startsWith(SAMPLE_DIAGRAM_PREFIX)) warnings.push({ scene: name, message: `"${name}" still uses the sample diagram, which is made up and not about your code. Draw your own or choose another before you share.` });
      else if (scene.confirmed_revision !== diagram.revision) warnings.push({ scene: name, message: `The diagram of "${name}" is not confirmed, or changed after you confirmed it.` });
      if (pinnedSnapshotId && diagram.snapshot_id !== pinnedSnapshotId) warnings.push({ scene: name, message: `The diagram of "${name}" was drawn on a different import than this tour uses.` });
      // Code references, once per diagram however many scenes use it.
      if (!reported.has(diagram.snapshot_id + scene.diagram_id)) {
        reported.add(diagram.snapshot_id + scene.diagram_id);
        for (const node of diagram.content.nodes) {
          for (const reference of node.references ?? []) {
            const file = files.get(`${diagram.snapshot_id}:${reference.path}`);
            if (!file) errors.push({ scene: name, message: `"${node.label}" in "${diagram.name}" points at ${reference.path}, which isn't in the imported code.` });
            else if (file.language === "image") errors.push({ scene: name, message: `"${node.label}" in "${diagram.name}" points at ${reference.path}, which is an image.` });
            else if (reference.end_line > file.line_count) errors.push({ scene: name, message: `"${node.label}" in "${diagram.name}" points at lines ${reference.start_line} to ${reference.end_line} of ${reference.path}, which has ${file.line_count} lines.` });
            else warnAboutTheLines({ name, diagram, node, reference, key: `${diagram.snapshot_id}:${reference.path}`, symbols, lines, warnings });
          }
        }
      }
      // Highlights must name parts the diagram still has.
      const nodeKeys = new Set(diagram.content.nodes.map((node) => node.key));
      const edgeKeys = new Set(diagram.content.edges.map((edge) => edge.key));
      const gone = (scene.highlights ?? []).some((highlight) => highlight.nodes.some((key) => !nodeKeys.has(key)) || highlight.edges.some((key) => !edgeKeys.has(key)));
      if (gone) errors.push({ scene: name, message: `A highlight in "${name}" points at a part that was removed from the diagram. Open the scene and remove it.` });
    } else if ((scene.highlights ?? []).length > 0) {
      errors.push({ scene: name, message: `"${name}" has highlights but no diagram.` });
    }
    for (const layer of scene.layers ?? []) {
      if (layer.kind !== "image") continue;
      const picture = recordings.get(layer.asset);
      if (!picture || picture.status !== "ready") errors.push({ scene: name, message: `A picture in "${name}" is missing or hasn't finished uploading. Remove it or add it again.` });
    }
    // A designed scene (task 50) draws its pictures from the published copies of the scene's picture layers. A picture the designed version uses
    // that is no longer on the scene is not part of what viewers can load, so they would see the designed scene without it.
    if (scene.composition) {
      const onScene = new Set((scene.layers ?? []).filter((layer) => layer.kind === "image").map((layer) => layer.asset));
      const lost = Object.values(scene.composition.pictures ?? {}).filter((picture) => !onScene.has(picture.asset)).length;
      if (lost > 0) warnings.push({ scene: name, message: `The designed version of "${name}" uses ${lost === 1 ? "a picture" : `${lost} pictures`} that is no longer on the scene, so viewers see it without ${lost === 1 ? "it" : "them"}. Put the picture back on the scene, or design it again.` });
    }
    if (!scene.recording && scene.duration_ms !== undefined) {
      // A silent scene with a length of its own is meant to be silent.
    } else if (!scene.recording) {
      warnings.push({ scene: name, message: `"${name}" has no recording, so viewers see it without narration.` });
    } else {
      const recording = recordings.get(scene.recording.id);
      if (!recording || recording.status !== "ready") errors.push({ scene: name, message: `The recording of "${name}" is missing or hasn't finished uploading. Record it again.` });
      else if (!transcripts.has(scene.recording.id)) warnings.push({ scene: name, message: `The recording of "${name}" has no transcript, so viewers get no captions.` });
      if (scene.trim && scene.recording.duration_ms && scene.trim.end_ms > scene.recording.duration_ms + 500) warnings.push({ scene: name, message: `"${name}" is trimmed to end after its recording does. Trim it again.` });
      if (scene.cuts?.length && scene.recording.duration_ms && scene.cuts.some((cut) => cut.start_ms > scene.recording.duration_ms + 500)) warnings.push({ scene: name, message: `"${name}" has a cut after the end of its recording. Check the cuts again.` });
      if (scene.trim) {
        const hidden = (scene.highlights ?? []).filter((highlight) => highlight.at_ms < scene.trim.start_ms || highlight.at_ms >= scene.trim.end_ms).length;
        if (hidden > 0) warnings.push({ scene: name, message: `${hidden === 1 ? "A highlight" : `${hidden} highlights`} in "${name}" ${hidden === 1 ? "falls" : "fall"} outside the trimmed part, so viewers never see ${hidden === 1 ? "it" : "them"}.` });
      }
    }
  });
  return { errors, warnings };
}

// Is this reference pointing at what the creator meant? These are warnings, not errors: the lines
// exist, so the tour works, but a viewer may see the wrong thing.
function warnAboutTheLines({ name, diagram, node, reference, key, symbols, lines, warnings }) {
  const where = `"${node.label}" in "${diagram.name}" (${reference.path}, lines ${reference.start_line} to ${reference.end_line})`;
  const known = symbols.get(key);
  if (reference.symbol && known) {
    const symbol = known.find((item) => item.qualified_name === reference.symbol);
    if (!symbol) warnings.push({ scene: name, message: `${where} is labelled ${reference.symbol}, which isn't in that file of the imported code.` });
    else if (symbol.start_line !== reference.start_line || symbol.end_line !== reference.end_line) {
      warnings.push({ scene: name, message: `${where} is labelled ${reference.symbol}, but that is at lines ${symbol.start_line} to ${symbol.end_line}.` });
    }
  }
  const text = lines.get(key);
  if (text) {
    const shown = text.slice(reference.start_line - 1, reference.end_line);
    if (shown.length > 0 && shown.every((line) => line.trim() === "")) warnings.push({ scene: name, message: `${where} points at blank lines.` });
  }
  const length = reference.end_line - reference.start_line + 1;
  if (length > LONG_RANGE_LINES) warnings.push({ scene: name, message: `${where} covers ${length} lines, which is a lot for a viewer to read. Point at the part you talk about.` });
}
