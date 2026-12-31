// Builds src/data/skill-index.json: the compact catalog the Nova planner chooses from.
// Run after editing the catalogs: node scripts/build-skill-index.mjs
import fs from 'node:fs';

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));

const styles = read('src/data/snow-styles.json').map((s) => ({
  id: s.id,
  type: 'style',
  title: s.title,
  group: s.collection,
  visualDesign: {
    look: s.look,
    technique: s.technique,
    family: s.family,
    layouts: s.layouts,
    colors: s.colors,
  },
  description: s.direction,
  example: s.example,
  guideKey: `skills/guides/style/${s.id}.md`,
}));

const production = read('src/data/snow-production.json').map((p) => ({
  id: p.id,
  type: 'production',
  title: p.title,
  group: p.category,
  kind: p.kind,
  description: p.brief,
  guideKey: `skills/guides/production/${p.id}.md`,
}));

fs.writeFileSync('src/data/skill-index.json', `${JSON.stringify({ styles, production }, null, 1)}\n`);
console.log(`styles=${styles.length} production=${production.length}`);
