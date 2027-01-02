// Local check of the director's pure parts on a downloaded kit: the shot menu, the script checks and the timeline.
// The script here is a hand-written stand-in (no Kiro call) and the word times are made up at 2.45 words a second.
// Run: node film-infra/worker/director-check.mjs <kit folder> <kitJobId> [timeline out]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ruleTemplates } from './studio.mjs';
import { buildTimeline, checkScript, defaultChoice, maxChapters, mustSayLines, numbersIn, paletteFrom, sceneData, shotMenu } from './director.mjs';

const [dir, kitJobId, out] = process.argv.slice(2);
const kit = JSON.parse(readFileSync(path.join(dir, 'kit.json'), 'utf8'));
// a stand-in repository picture, so the picture path is checked even on a kit that has none
if (!kit.components.some((c) => c.kind === 'picture')) {
  kit.components.push({ id: 'r1', kind: 'picture', title: 'blood moon', why: 'Picture in the repository', score: 7, by: 'code', status: 'ready', seen: 'A ship under a red moon', picture: { ref: 'r1', file: 'Documents/gallery/08-blood-moon.png', upload: 'repo-images/r01.png', width: 1920, height: 1080 } });
}
// a stand-in 3D model, so the model shot is built too
if (!kit.components.some((c) => c.kind === 'model')) {
  kit.components.push({ id: 'm1', kind: 'model', title: 'Captain', why: '3D model from the repository', score: 7, by: 'code', status: 'ready', model: { file: 'public/models/captain.glb', upload: 'repo-models/m01.glb', facts: { animations: ['Walk'] } } });
}
// a stand-in designed diagram on the first diagram, so the designed path is built too
const firstDiagram = kit.components.find((c) => c.kind === 'diagram');
if (firstDiagram && !firstDiagram.designed) Object.assign(firstDiagram, { designed: `kit/data/${firstDiagram.id}.diagram.json`, design: { type: 'architecture', steps: [{ step: 1, labels: ['Keyboard'] }, { step: 2, labels: ['battle runner'] }] } });
// the default choice: at least one of every kind, then by score with no kind over about 40 %, sized to the length
{
  const part = (id, kind, score) => ({ id, kind, score, status: 'ready' });
  const k = { components: [...Array.from({ length: 10 }, (_, i) => part(`p${i}`, 'picture', 9)), part('m1', 'model', 5), part('m2', 'model', 4), part('m3', 'model', 3), part('d1', 'diagram', 2), part('d2', 'diagram', 1), part('pal', 'palette', 8)] };
  const pick = defaultChoice(k, 90);
  const kinds = (ids) => ids.map((id) => k.components.find((c) => c.id === id).kind);
  assert.ok(kinds(pick).includes('model') && kinds(pick).includes('diagram'), `every kind is in the default choice: ${pick.join(',')}`);
  assert.ok(kinds(pick).filter((x) => x === 'picture').length <= Math.ceil((maxChapters(90) + 2) * 0.4), 'pictures do not take over');
  assert.ok(pick.includes('pal'), 'the palette is always chosen');
  assert.ok(pick.length <= maxChapters(90) + 3, `sized to the film: ${pick.length}`);
  console.log(`default choice for 10 pictures, 3 models, 2 diagrams at 90 s: ${kinds(pick).join(' ')}`);
}
const { usable, grounding } = shotMenu(kit, null);
console.log(`shots: ${usable.map((u) => `${u.id}:${u.shot}`).join(' ')}`);

const pick = (shot) => usable.filter((u) => u.shot === shot).map((u) => u.id);
const filler = 'This part shows what the product does and why it matters to the people who use it every day.';
const chapters = [
  ...pick('particles').map((id) => ({ narration: filler, shot: { use: id, heading: 'Put ideas to the test' } })),
  { narration: filler, shot: { use: 'title' } },
  ...pick('screen').map((id) => ({ narration: filler, shot: { use: id, heading: 'The sample review' } })),
  ...pick('picture').map((id) => ({ narration: filler, shot: { use: id, heading: 'Under a blood moon' } })),
  ...pick('model').map((id) => ({ narration: filler, shot: { use: id, heading: 'Meet the captain' } })),
  ...pick('fact').map((id) => ({ narration: filler, shot: { use: id, heading: 'Unknown stays unknown' } })),
  ...pick('diagram').map((id) => ({ narration: filler, shot: { use: id, heading: 'How it is built' } })),
  { narration: filler, shot: { use: 'words', words: 'Evidence first. A person decides.', highlight: ['evidence'] } },
  ...pick('logo').map((id) => ({ narration: filler, shot: { use: id } })),
];
const script = { title: kit.summary.name, tagline: 'Put ideas to the test', chapters };
const total = chapters.reduce((s, c) => s + c.narration.split(' ').length, 0);

// the checks catch a made-up number, a missing must-say line and an unknown id
assert.deepEqual(numbersIn('from 69 to 84, and 1,200 users.'), ['69', '84', '1200']);
assert.deepEqual(mustSayLines({ mustSay: 'AWS Hackathon\n\n  Built in 30 days ' }), ['AWS Hackathon', 'Built in 30 days']);
assert.deepEqual(mustSayLines({ notes: 'Made for “Kiroween 2026” by a team of two. Say "You run your business. We find your deal."' }), ['Kiroween 2026', 'You run your business. We find your deal.']);
const ctx = { usable, grounding, targetWords: total, mustSay: ['never invented'] };
const bad = structuredClone(script);
bad.chapters[0].narration += ' It has 4000 users.';
bad.chapters.push({ narration: filler, shot: { use: 'c999' } });
const errors = checkScript(bad, ctx);
assert.ok(errors.some((e) => e.includes('number 4000')), 'made-up number caught');
assert.ok(errors.some((e) => e.includes('c999')), 'unknown id caught');
assert.ok(errors.some((e) => e.includes('word for word')), 'must-say caught');
const okErrors = checkScript(script, { ...ctx, mustSay: [] });
console.log(`script check on the stand-in: ${okErrors.length ? okErrors.join('; ') : 'no problems'}`);

let cursor = 1.2;
const timed = chapters.map((c) => {
  const words = c.narration.split(' ').map((w, i) => ({ w, t: i / 2.45 }));
  const ch = { start: cursor, duration: words.length / 2.45 + 0.3, words: words.map((w) => ({ ...w, w: w.w.replace(/[.,]$/, '') })), text: c.narration };
  cursor += ch.duration + 0.45;
  return ch;
});
const factAt = chapters.findIndex((c) => kit.components.find((x) => x.id === c.shot.use)?.kind === 'fact');
assert.ok(sceneData({ kit, script, chapters: timed, i: factAt }), 'a fact chapter has scene data');
assert.equal(sceneData({ kit, script, chapters: timed, i: chapters.findIndex((c) => c.shot.use === 'title') })?.kind, 'title');
assert.equal(sceneData({ kit, script, chapters: timed, i: chapters.findIndex((c) => kit.components.find((x) => x.id === c.shot.use)?.kind === 'picture') }), null, 'a picture chapter keeps its own shot');
const timeline = buildTimeline({ kit, kitJobId, collectJobId: kit.sourceJobId, script, chapters: timed, palette: paletteFrom(kit), audioKey: 'film-x/narration.wav', scenes: { [factAt]: { code: 's.text(s.data.heading, 100, 100, {});', skill: 'snow-x' } }, templates: ruleTemplates(chapters.map((c, i) => ({ i, sd: sceneData({ kit, script, chapters: timed, i }) })).filter((x) => x.sd && x.i !== factAt).map(({ i, sd }) => ({ index: i, kind: sd.kind, duration: sd.duration, data: sd.data }))) });
const tplEvents = timeline.events.filter((e) => e.type === 'template');
assert.ok(tplEvents.length >= 1, 'text chapters get scene templates');
assert.ok(tplEvents.every((e) => e.data && e.template), 'template events carry their data');
console.log(`templates: ${tplEvents.map((e) => e.template).join(' ')}`);
assert.ok(timeline.events.some((e) => e.type === 'scene' && e.scene === `ch${factAt + 1}`), 'the designed scene replaces the plain fact layout');
assert.ok(timeline.scenes[`ch${factAt + 1}`]?.data?.heading, 'the scene carries its data');
assert.ok(timeline.events.some((e) => e.type === 'model') && Object.keys(timeline.assets.models).length >= 1, 'the model shot and asset are built');
console.log(`timeline: ${timeline.durationSec} s, ${timeline.events.length} events, ${timeline.words.length} words, palette ${JSON.stringify(timeline.palette)}`);
console.log(`assets: ${JSON.stringify(timeline.assets)}`);
if (out) writeFileSync(out, JSON.stringify(timeline, null, 1));
