// Local check of the code-made diagram layout on the real diagrams of the saved kits. No browser, no Kiro.
// Run: node film-infra/worker/layout-check.mjs <kit folder> [<kit folder> ...] [--svg out-folder]
// Checks: boxes inside the safe area, no box overlaps, no connector runs through a box, every edge drawn, and steps 1..8.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { H, layoutDiagram, layerNodes, SAFE, W, wrap } from './diagram-layout.mjs';

const pal = { bg: '#0b0a10', surface: '#15131d', text: '#f4f1ff', muted: '#a9a4bd', accent: '#a78bfa', accent2: '#5eead4' };

// wrap
assert.deepEqual(wrap('one two three', 20, 90, 2), ['one two', 'three']);
// a file path breaks at a separator, not mid-word ("game/battleRun" + "ner.ts" was refused as invented text)
assert.deepEqual(wrap('game/battleRunner.ts', 22, 220, 2), ['game/', 'battleRunner.ts']);
// the SVG is valid XML (a bare data-motion-item attribute made every code diagram fail the check's XML parser)
{
  const r0 = layoutDiagram({ nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }], palette: pal });
  assert.ok(!/data-motion-item(?!=)/.test(r0.svg), 'every attribute has a value');
}
assert.ok(wrap('a very long description that keeps going and going', 14, 120, 2, true).at(-1).endsWith('…'), 'cut text ends with an ellipsis');

// layers: a chain, a fork and a cycle
const L = layerNodes([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'a', to: 'd' }, { from: 'c', to: 'a' }]);
assert.deepEqual([...L.entries()], [['a', 0], ['b', 1], ['c', 2], ['d', 1]]);

const args = process.argv.slice(2);
const svgOut = args.includes('--svg') ? args[args.indexOf('--svg') + 1] : null;
const dirs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--svg');
if (svgOut) mkdirSync(svgOut, { recursive: true });

const inside = (p, b, m = 2) => p[0] > b.x + m && p[0] < b.x + b.w - m && p[1] > b.y + m && p[1] < b.y + b.h - m;
const crosses = (a, b, box, m = 2) => {
  const x0 = Math.min(a[0], b[0]);
  const x1 = Math.max(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  const y1 = Math.max(a[1], b[1]);
  return x1 > box.x + m && x0 < box.x + box.w - m && y1 > box.y + m && y0 < box.y + box.h - m;
};

let total = 0;
for (const dir of dirs) {
  const kit = JSON.parse(readFileSync(path.join(dir, 'kit.json'), 'utf8'));
  for (const c of kit.components.filter((x) => x.kind === 'diagram' && x.graph?.nodes?.length)) {
    const r = layoutDiagram({ nodes: c.graph.nodes, edges: c.graph.edges, palette: pal });
    const tag = `${path.basename(dir)} ${c.id} (${c.graph.nodes.length} nodes, ${c.graph.edges.length} edges)`;
    assert.ok(r.fits, `${tag}: does not fit the frame`);
    for (const b of r.boxes) {
      assert.ok(b.x >= SAFE.left && b.x + b.w <= SAFE.right && b.y >= SAFE.top - 1 && b.y + b.h <= SAFE.bottom + 1, `${tag}: box ${b.id} outside the safe area (${b.x},${b.y},${b.w},${b.h})`);
    }
    for (let i = 0; i < r.boxes.length; i++) {
      for (let j = i + 1; j < r.boxes.length; j++) {
        const a = r.boxes[i];
        const b = r.boxes[j];
        assert.ok(!(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y), `${tag}: boxes ${a.id} and ${b.id} overlap`);
      }
    }
    for (const e of r.routes) {
      for (let k = 0; k < e.pts.length - 1; k++) {
        const [p, q] = [e.pts[k], e.pts[k + 1]];
        assert.ok(p[0] >= 0 && p[0] <= W && q[0] >= 0 && q[0] <= W && p[1] >= 0 && p[1] <= H && q[1] >= 0 && q[1] <= H, `${tag}: route ${e.from}->${e.to} leaves the frame`);
        assert.ok(p[0] === q[0] || p[1] === q[1], `${tag}: route ${e.from}->${e.to} has a diagonal segment`);
        for (const box of r.boxes) assert.ok(!crosses(p, q, box), `${tag}: route ${e.from}->${e.to} runs through box ${box.id}`);
      }
    }
    const drawn = (r.svg.match(/data-from=/g) ?? []).length;
    assert.equal(drawn, r.routes.length, `${tag}: every kept edge is drawn`);
    assert.ok(r.steps.length >= 1 && r.steps.every((s) => s.step >= 1 && s.step <= 8), `${tag}: steps 1..8`);
    console.log(`ok  ${tag}: ${r.nodeCount} boxes in ${r.cols} col x ${r.rows} row, ${r.routes.length} connectors, ${r.steps.length} steps${r.dropped.length ? `, dropped ${r.dropped.join(',')}` : ''}`);
    if (svgOut) writeFileSync(path.join(svgOut, `${path.basename(dir)}-${c.id}.svg`), r.svg);
    total++;
  }
}
console.log(`layout checks passed on ${total} diagram(s)`);
