// Local check of the studio's pure parts (no browser, no Kiro): which scene code is refused, which rendered frames are
// rejected, skill picking, and which diagrams are designed. Run: node film-infra/worker/studio-check.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
process.env.SNOW_SKILLS_DIR = path.join(here, '..', '..', 'snow-skills', 'Snow-PrePeoduction');
const { checkDirection, codeProblems, frameProblems, layoutsFor, parseScene, skillCandidates, usedDiagrams } = await import('./studio.mjs');

// the reply: a json block then a js block; "```js" must not match "```json"
const f3 = '```';
const reply = `${f3}json\n{"skill":"snow-lemo-countdown"}\n${f3}\n${f3}js\n// the body\ns.text(s.data.heading, 100, 100, {});\n${f3}`;
assert.deepEqual(parseScene(reply), { meta: { skill: 'snow-lemo-countdown' }, code: '// the body\ns.text(s.data.heading, 100, 100, {});' });
assert.equal(parseScene(`${f3}json\n{"skill":"x"}\n${f3}`).code, null, 'no js block means no code');
assert.equal(parseScene(`${f3}javascript\nctx.save();\n${f3}`).code, 'ctx.save();');

// code that reaches outside the toolbox is refused, comments and strings do not count
const good = `// draw this scene
const k = s.ease.out(s.at(s.t, 0, 1));
for (let i = 0; i < 5; i++) { s.glow(s.w * 0.5, s.h * 0.4, 200, 'accent', 0.2); }
s.text(s.data.heading, s.w * 0.08, s.h * 0.3, { size: 96, color: 'text', maxWidth: s.w * 0.84, alpha: k });
const label = "not a window or document";`;
assert.deepEqual(codeProblems(good), []);
for (const bad of ['window.location = "x"; ctx.fillRect(0,0,1,1); ctx.fillRect(0,0,1,1);', 'fetch("http://x.example/a").then(() => 1); ctx.fillRect(0,0,1,1); ctx.save();', 'while (true) { ctx.fillRect(0, 0, 1, 1); } ctx.save(); ctx.restore(); ctx.save();', 'const a = new Date(); ctx.fillRect(0,0,1,1); ctx.save(); ctx.restore(); ctx.save();', 'ctx.fillRect(Math.random()*9, 0, 1, 1); ctx.save(); ctx.restore(); ctx.save(); ctx.restore();', 'ctx.canvas.toDataURL(); ctx.save(); ctx.restore(); ctx.save(); ctx.restore(); ctx.save();', 'const f = ctx.constructor.constructor("return 1"); ctx.save(); ctx.restore(); ctx.save();', 'const o = s["con" + "structor"]; ctx.save(); ctx.restore(); ctx.save(); ctx.restore(); ctx.save();', 'ctx.save(', 'short']) {
  assert.ok(codeProblems(bad).length, `refused: ${bad.slice(0, 40)}`);
}

// frames: invented words, margins, captions band, overlap, slow, missing end text
const data = { heading: 'Unknown stays unknown', text: 'keeps unknown as unknown', words: [{ w: 'Unknown', t: 0.4 }] };
const box = (text, x, y, w = 200, h = 40, alpha = 1) => ({ text, x, y, w, h, size: 40, alpha });
const frame = (boxes, t = 1, ms = 20) => ({ t, ms, boxes, jpg: '' });
const ok = { frames: [frame([box('Unknown stays unknown', 60, 100)]), frame([box('Unknown stays unknown', 60, 100)], 3), frame([box('Unknown stays unknown', 60, 100)], 5.8)] };
assert.deepEqual(frameProblems(ok, data), []);
const has = (r, re) => frameProblems(r, data).some((p) => re.test(p));
assert.ok(has({ frames: [frame([box('Seven thousand users', 60, 100)])] }, /not in s\.data/), 'invented words');
assert.ok(has({ frames: [frame([box('Unknown', 5, 100)])] }, /outside the margins/), 'margins');
assert.ok(has({ frames: [frame([box('Unknown', 60, 470)])] }, /bottom 18%/), 'captions band');
assert.ok(has({ frames: [frame([box('Unknown', 60, 100), box('stays', 100, 110)])] }, /overlap/), 'overlap');
assert.ok(has({ frames: [frame([box('Unknown', 60, 100)], 1, 400)] }, /took 400 ms/), 'slow frame');
assert.ok(has({ frames: [frame([box('Unknown', 60, 100)], 1), frame([], 5.8)] }, /no readable text/), 'empty ending');
assert.ok(has({ error: 'x is not defined' }, /threw/), 'thrown');

// skills: designed-scene skills fit the chapter, differ chapter to chapter, and exist on disk
const fact = { kind: 'fact', data: { value: '', text: 'unknown stays unknown', heading: 'Unknown stays unknown' } };
assert.deepEqual(layoutsFor({ kind: 'title', data: {} }), ['title', 'statement']);
const a = skillCandidates(fact, 0);
const b = skillCandidates(fact, 1, new Set(a.map((s) => s.id)));
assert.equal(a.length, 3);
assert.equal(b.length, 3);
assert.ok(a.every((s) => s.route === 'Designed scene'));
assert.ok(!b.some((s) => a.some((x) => x.id === s.id)), 'no skill reused while others fit');

// diagrams to design: only the chosen, best first, at most four
const kit = { components: ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, kind: 'diagram', status: 'ready', score: i, mermaid: { raw: 'flowchart LR\nA-->B' } })).concat([{ id: 'x', kind: 'picture', status: 'ready', score: 9 }]) };
// only the diagrams the script uses, in script order
assert.deepEqual(usedDiagrams(kit, { chapters: ['c', 'x', 'a', 'c'].map((use) => ({ shot: { use } })) }).map((c) => c.id), ['c', 'a']);
// art direction keeps only what fits the graph
const g = { nodes: [{ id: 'A', label: 'Rubric engine packages/core' }, { id: 'B', label: 'Hono server' }, { id: 'C', label: 'PostgreSQL' }], edges: [] };
assert.deepEqual(checkDirection({ focal: ['B', 'Z'], labels: { A: 'Rubric engine', B: 'Fast API', Z: 'x' }, order: [['C'], ['A', 'B'], ['A', 'Q']] }, g), { focal: ['B'], labels: { A: 'Rubric engine' }, order: [['C'], ['A', 'B']] });
assert.deepEqual(checkDirection(null, g), {});
console.log('studio checks: all passed');
