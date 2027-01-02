// Local reproduction of the studio's diagram check: lays out one diagram of a saved kit with the code layout and writes a page
// that runs the same clean/measure script (from diagram.mjs) on it, then prints the problem list into the page for
// `msedge --headless --dump-dom`. The problem rules are re-applied here in Node from the measured boxes.
// Run: node film-infra/worker/diagram-repro.mjs <kit folder> <diagram id> <out folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { layoutDiagram } from './diagram-layout.mjs';

const [dir, id, out] = process.argv.slice(2);
const kit = JSON.parse(readFileSync(path.join(dir, 'kit.json'), 'utf8'));
const c = kit.components.find((x) => x.id === id);
if (!c) throw new Error(`no component ${id}`);
const pal = { bg: '#1a1208', surface: '#231a10', text: '#f4f1ff', muted: '#b9ad99', accent: '#ffb347', accent2: '#ffe2a8' };
const r = layoutDiagram({ nodes: c.graph.nodes, edges: c.graph.edges, palette: pal });
const src = readFileSync(new URL('./diagram.mjs', import.meta.url), 'utf8');
const start = src.indexOf('const CHECK_PAGE = `');
const end = src.indexOf('</html>`;', start);
const page = new Function('W', 'H', `return \`${src.slice(start + 'const CHECK_PAGE = `'.length, end + '</html>'.length)}\`;`)(1280, 720);
const runner = `<pre id="out"></pre><script>
window.onerror = (m, s, l, c, e) => { document.getElementById('out').textContent = 'page error: ' + m + ' at ' + l + ':' + c; };
const svg = ${JSON.stringify(r.svg)};
const cleaned = window.clean(svg);
const m = window.measure(cleaned.svg);
const spills = [], overlaps = [], outside = [];
for (const t of m.texts) {
  const n = m.nodes.find((x) => x.id === t.node);
  if (n && (t.x < n.x - 2 || t.x + t.w > n.x + n.w + 2 || t.y < n.y - 2 || t.y + t.h > n.y + n.h + 2)) spills.push(t.text + ' (text ' + Math.round(t.w) + 'x' + Math.round(t.h) + ' in box ' + Math.round(n.w) + 'x' + Math.round(n.h) + ')');
  if (t.x < 23 || t.x + t.w > 1257 || t.y < 63 || t.y + t.h > 601) outside.push(t.text + ' y ' + Math.round(t.y) + '..' + Math.round(t.y + t.h));
}
for (let i = 0; i < m.texts.length; i++) for (let j = i + 1; j < m.texts.length; j++) { const a = m.texts[i], b = m.texts[j]; const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x); const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (ox > 2 && oy > 2) overlaps.push(a.text + ' / ' + b.text); }
document.getElementById('out').textContent = JSON.stringify({ removed: cleaned.removed, texts: m.texts.length, nodes: m.nodes.length, spills, overlaps, outside, fonts: [...new Set(m.texts.map((t) => t.size))] }, null, 1);
</script>`;
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'page.html'), page.replace('</body></html>', `${runner}</body></html>`));
writeFileSync(path.join(out, 'diagram.svg'), r.svg);
console.log(`laid out ${r.nodeCount} boxes, fits ${r.fits}; page written`);
