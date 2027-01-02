// Local check of the diagram artist's code-side checks and the page scripts it runs in Chromium (parse only).
// Run: node film-infra/worker/diagram-check.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findProblems, H, typesFor, W } from './diagram.mjs';
import { stepTimes } from './director.mjs';

// the page script inside diagram.mjs parses
const src = readFileSync(new URL('./diagram.mjs', import.meta.url), 'utf8');
const start = src.indexOf('const CHECK_PAGE = `');
const end = src.indexOf('</html>`;', start);
const html = new Function('W', 'H', `return \`${src.slice(start + 'const CHECK_PAGE = `'.length, end + '</html>'.length)}\`;`)(W, H);
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);

const text = (t, x, y, w, h, node = null, size = 18) => ({ text: t, x, y, w, h, size, node, step: '1' });
const measured = {
  texts: [text('Hono server', 100, 100, 120, 20, 'API'), text('Redis cache', 110, 105, 120, 20, 'X'), text('Queue', 1250, 300, 60, 20, 'Q'), text('1200 users', 400, 400, 90, 20, 'API', 11)],
  nodes: [{ id: 'API', x: 90, y: 90, w: 140, h: 40 }, { id: 'X', x: 100, y: 95, w: 140, h: 40 }, { id: 'Q', x: 1240, y: 290, w: 80, h: 40 }],
  items: [{ step: 1, labels: ['Hono server'] }, { step: 9, labels: ['Queue'] }],
};
const problems = findProblems(measured, 'API[Hono server] --> Q[Queue]', ['API', 'Q']);
const has = (re) => problems.some((p) => re.test(p));
assert.ok(has(/Redis cache.*not in the source/), 'invented label');
assert.ok(has(/number 1200/), 'invented number');
assert.ok(has(/Hono server.*Redis cache.*overlap/), 'text overlap');
assert.ok(has(/Queue.*leaves the allowed area/), 'outside the frame');
assert.ok(has(/boxes API and X overlap/), 'box overlap');
assert.ok(has(/data-node ids X/), 'unknown id');
assert.ok(has(/whole number from 1 to 8/), 'bad step');
assert.ok(has(/11px/), 'small text');
assert.ok(!has(/"Hono server" uses words/), 'source words allowed');

// steps are timed to the first spoken word that names them
const ch = { start: 10, duration: 8, words: [{ w: 'Requests', t: 0 }, { w: 'reach', t: 0.5 }, { w: 'the', t: 0.8 }, { w: 'Hono', t: 1 }, { w: 'server,', t: 1.3 }, { w: 'then', t: 3 }, { w: 'the', t: 3.3 }, { w: 'queue', t: 3.6 }] };
const times = stepTimes([{ step: 1, labels: ['Hono server'] }, { step: 2, labels: ['Queue'] }, { step: 3, labels: ['Worker'] }], ch, 9.7, 18);
assert.equal(times[0].at, 10.85);
assert.equal(times[1].at, 13.45);
assert.ok(times[2].at > times[1].at && times[2].at <= 16.5, 'unnamed step spread, in order, before the end');
const fence = '```';
assert.deepEqual(typesFor(`x\n${fence}mermaid\nsequenceDiagram\n  A->>B: hi\n${fence}`), ['type-sequence']);
assert.deepEqual(typesFor(`x\n${fence}mermaid\nflowchart LR\nA-->B\n${fence}`), ['type-architecture', 'type-flowchart', 'type-data-flow']);
assert.deepEqual(typesFor('An architecture diagram built from the code graph.'), ['type-architecture', 'type-data-flow']);
console.log('diagram checks: all passed', JSON.stringify(times));
