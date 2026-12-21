// The facts of a built scene, for the scene code writer (task 50). A scene that was built by a scene run (shared/storyboard.js, layersFor)
// has been through the grounding checks: its figures were read in the repository, it has no placeholder text. This turns its layers back
// into plain facts, so the model that designs the scene may show exactly those words and numbers and no others.
//
//   factsOfScene(scene) -> { facts, pictures }
//     facts     { title, headline, lines, steps?, stats?, result?, picture? }  (what the model sees as `data`)
//     pictures  [{ key, asset, alt }]  the tour's picture assets the scene uses, by the key facts.picture.key
const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const byPosition = (a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0);

export function factsOfScene(scene) {
  const layers = Array.isArray(scene?.layers) ? scene.layers : [];
  const texts = layers.filter((layer) => layer.kind === "text" && layer.style !== "numeral" && clean(layer.text)).sort(byPosition);
  const headline = texts.find((layer) => layer.size === "display" || layer.size === "large") ?? texts[0] ?? null;
  const lines = texts.filter((layer) => layer !== headline).map((layer) => clean(layer.text));
  const facts = { title: clean(scene?.title) };
  if (headline) facts.headline = clean(headline.text);
  if (lines.length) facts.lines = lines;
  const steps = layers.find((layer) => layer.kind === "steps");
  if (steps?.items?.length) facts.steps = steps.items.map((item) => ({ label: clean(item.label), ...(clean(item.detail) ? { detail: clean(item.detail) } : {}) }));
  const stats = layers.find((layer) => layer.kind === "stats");
  if (stats?.items?.length) facts.stats = stats.items.map((item) => ({ value: clean(item.value), label: clean(item.label) }));
  const result = layers.find((layer) => layer.kind === "result");
  if (result) {
    facts.result = {
      ...(clean(result.heading) ? { heading: clean(result.heading) } : {}),
      ...(clean(result.badge) ? { badge: clean(result.badge) } : {}),
      ...(clean(result.note) ? { note: clean(result.note) } : {}),
      rows: (result.rows ?? []).map((row) => ({ label: clean(row.label), value: row.value, text: clean(row.text) })),
    };
  }
  const pictures = [];
  const image = layers.find((layer) => layer.kind === "image" && typeof layer.asset === "string");
  if (image) {
    pictures.push({ key: "picture", asset: image.asset, alt: clean(image.alt) });
    facts.picture = { key: "picture", alt: clean(image.alt), ...(image.heat ? { heat: { x: image.heat.x, y: image.heat.y, r: image.heat.r } } : {}) };
  }
  return { facts, pictures };
}

/** True when a scene has something to design: at least a headline, a line, steps, stats or a result. */
export function hasSomethingToShow(facts) {
  return Boolean(facts.headline || facts.lines?.length || facts.steps?.length || facts.stats?.length || facts.result?.rows?.length);
}
