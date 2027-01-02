// 'film' jobs: the director. It turns a kit and the user's choices into a narrated timeline.
//  1. Kiro writes the script: chapters of narration, each with one shot that uses a kit component.
//     Checked in code: shape, component ids, numbers only from the kit's sourced text, the user's must-say line.
//  2. Amazon Polly speaks each chapter (in parallel) and returns the time of every word.
//  3. The timeline is built from those times, so words, shots and captions land on the voice.
// The server then renders the timeline in parallel segments and joins them (render.mjs).
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { extractJson, keyStatus, runKiro } from './kiro.mjs';
import { labelOf } from './scan.mjs';
import { chooseTemplates, designDiagrams, designScenes, ruleTemplates, usedDiagrams } from './studio.mjs';

const MODEL = 'claude-sonnet-5.5';
// Polly neural Matthew at the default rate: 396 words took 141 s of speech in film-mydiqv4x-7de4e9 (2.8 words a second)
const WORDS_PER_SEC = 2.8;
const LEAD = 1.2;
const GAP = 0.45;
const OUTRO = 3.2;

const fetchJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`download answered ${res.status}`);
  return res.json();
};

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-400)}`))));
  });
}

// ---------------------------------------------------------------- text helpers
export const plain = (s) =>
  String(s ?? '')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
export const numbersIn = (s) => (String(s).match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, '').replace(/,/g, ''));
/** The maker's must-say items: one per line. */
export const mustSayLines = (story) => {
  // the older form had its own field (one item per line); the single notes field marks them with double quotes
  const quoted = [...String(story?.notes ?? '').matchAll(/["“”]([^"“”\n]{2,120})["“”]/g)].map((m) => m[1]);
  return [...String(story?.mustSay ?? '').split('\n'), ...quoted]
    .map(plain)
    .filter((l) => l.length >= 2)
    .slice(0, 5);
};
const wordCount = (s) => plain(s).split(/\s+/).filter(Boolean).length;
const norm = (s) => plain(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- what the script may use
/**
 * What a film uses when the user has not chosen: everything rated 6 or more, plus the best three screens that are
 * not empty and the best four repository pictures, whatever their rating, because screens are the demo (a screen rating can be low when the vision check
 * did not run and Kiro judged the page from its text alone). The same rule pre-selects the cards on /film/new.
 */
export function defaultChoice(kit, durationSec = 90) {
  // The same rule runs on /film/new (src/lib/film/choice.ts) to pre-select the cards; keep the two in step.
  const SHOT_KINDS = ['picture', 'screen', 'model', 'diagram', 'fact', 'point-set', 'svg-path'];
  const room = maxChapters(durationSec) + 2;
  const cap = Math.max(2, Math.ceil(room * 0.4)); // no kind takes more than about 40 % of the shots
  const ready = kit.components.filter((c) => c.status === 'ready' && SHOT_KINDS.includes(c.kind) && !c.emptyState);
  const byScore = (a, b) => (b.score ?? 0) - (a.score ?? 0);
  const chosen = [];
  const count = {};
  const take = (c) => {
    chosen.push(c);
    count[c.kind] = (count[c.kind] ?? 0) + 1;
  };
  // 1. the best of every kind the kit has: a kit with 10 pictures, 3 models and 2 diagrams gets at least one of each
  for (const kind of SHOT_KINDS) {
    const best = ready.filter((c) => c.kind === kind).sort(byScore)[0];
    if (best) take(best);
  }
  // 2. the rest by score, a kind at a time, until the film is full
  for (const c of ready.slice().sort(byScore)) {
    if (chosen.length >= room) break;
    if (chosen.includes(c) || (count[c.kind] ?? 0) >= cap) continue;
    take(c);
  }
  // the palette colours the film whatever it shows
  const palette = kit.components.find((c) => c.kind === 'palette' && c.status === 'ready');
  return [...chosen.map((c) => c.id), ...(palette ? [palette.id] : [])];
}

/** The shots the kit offers, described for the model, plus the text that grounds facts and numbers. */
export function shotMenu(kit, chosenIds, durationSec = 90) {
  const chosen = new Set(chosenIds?.length ? chosenIds : defaultChoice(kit, durationSec));
  const usable = [];
  // once the artist has designed any diagram, the undesigned ones stay out (their plain drawing looked broken next to them)
  const anyDesigned = kit.components.some((c) => c.kind === 'diagram' && c.designed);
  for (const c of kit.components) {
    if (anyDesigned && c.kind === 'diagram' && !c.designed) continue;
    if (!chosen.has(c.id) || c.status !== 'ready') continue;
    const base = { id: c.id, title: plain(c.title), why: plain(c.why) };
    if (c.kind === 'screen' && c.screen?.screenshot) usable.push({ ...base, shot: 'screen', seen: plain(c.seen).slice(0, 400) });
    else if (c.kind === 'model' && c.model?.upload) usable.push({ ...base, shot: 'model', seen: plain(`A 3D model of ${c.title}, turning on screen.` + (c.model.facts?.animations?.length ? ' It is animated.' : '')) });
    else if (c.kind === 'picture' && c.picture?.upload) usable.push({ ...base, shot: 'picture', seen: plain(c.seen || c.title).slice(0, 400) });
    else if (c.kind === 'diagram' && (c.designed || c.graph?.nodes?.length)) {
      // a designed diagram is narrated in the order its steps appear
      const order = c.design?.steps?.length ? c.design.steps.map((s) => s.labels.map(plain).join(' / ')).filter(Boolean) : c.graph.nodes.map((n) => plain(n.label));
      usable.push({ ...base, shot: 'diagram', nodes: order.slice(0, 14).map((l) => l.slice(0, 80)), ...(c.design?.type ? { why: `${base.why} Drawn as a ${c.design.type} diagram; it builds up in this order.` } : {}) });
    }
    else if (c.kind === 'fact' && c.sources?.length) usable.push({ ...base, shot: 'fact', quote: plain(c.sources[0].text).slice(0, 300) });
    else if (c.kind === 'point-set') usable.push({ ...base, shot: 'particles' });
    else if (c.kind === 'svg-path') usable.push({ ...base, shot: 'logo' });
  }
  const grounding = [
    kit.summary?.name,
    kit.summary?.oneLine,
    ...(kit.summary?.features ?? []).map((f) => f.text),
    ...kit.components.flatMap((c) => [c.title, c.seen, ...(c.sources ?? []).map((s) => s.text), ...(c.graph?.nodes ?? []).map((n) => n.label)]),
  ]
    .filter(Boolean)
    .map(plain)
    .join('\n');
  return { usable, grounding, chosen: [...chosen] };
}

const Shot = z.object({
  use: z.string().min(1).max(40),
  heading: z.string().max(60).optional(),
  words: z.string().max(120).optional(),
  highlight: z.array(z.string().max(30)).max(3).optional(),
});
const Script = z.object({
  title: z.string().min(1).max(60),
  tagline: z.string().min(1).max(80),
  chapters: z
    .array(z.object({ narration: z.string().min(8).max(420), shot: Shot }))
    .min(4)
    .max(26),
});

/** Checks the model's script against the kit. Returns a list of problems in plain words. */
export function checkScript(script, { usable, grounding, targetWords, mustSay, durationSec }) {
  const errors = [];
  const ids = new Map(usable.map((u) => [u.id, u]));
  const allowed = new Set(numbersIn(grounding));
  const used = new Map();
  script.chapters.forEach((ch, i) => {
    const n = i + 1;
    const u = ch.shot.use;
    if (u !== 'title' && u !== 'words' && !ids.has(u)) errors.push(`chapter ${n}: shot.use "${u}" is not a component id, "title" or "words"`);
    if (u === 'words' && !ch.shot.words) errors.push(`chapter ${n}: a words shot needs shot.words`);
    used.set(u, (used.get(u) ?? 0) + 1);
    const wc = wordCount(ch.narration);
    if (wc > 55) errors.push(`chapter ${n}: narration has ${wc} words; keep each chapter under 55`);
    for (const text of [ch.narration, ch.shot.heading, ch.shot.words]) {
      for (const num of numbersIn(text ?? '')) if (!allowed.has(num)) errors.push(`chapter ${n}: the number ${num} is not in the kit's sourced text`);
    }
    if (/[\p{Extended_Pictographic}]/u.test(ch.narration)) errors.push(`chapter ${n}: narration has emoji`);
  });
  // every chosen shot must appear, unless there are more of them than the film has chapters for
  const unused = usable.filter((u) => !used.has(u.id));
  const room = durationSec ? maxChapters(durationSec) : Infinity;
  if (usable.length <= room) for (const u of unused) errors.push(`component ${u.id} (${u.title}) was chosen by the user but is not used`);
  else if (used.size < Math.min(usable.length, room) * 0.7) errors.push(`only ${used.size} different shots are used; use at least ${Math.ceil(room * 0.7)} of the listed shots`);
  // diagrams explain; they do not carry the film. At most about a third of the chapters (8 of 15 in one Ghostlight film)
  const diagramShots = script.chapters.filter((c) => ids.get(c.shot.use)?.shot === 'diagram').length;
  const diagramRoom = Math.max(1, Math.round(script.chapters.length * 0.3));
  if (diagramShots > diagramRoom) errors.push(`${diagramShots} chapters show a diagram; use at most ${diagramRoom} and show pictures, screens and facts in the others`);
  // every kind of material the kit has gets at least one shot: a film without its diagram is what made FindMyDeal basic
  for (const kind of ['diagram', 'screen', 'picture', 'model', 'particles', 'logo']) {
    const ofKind = usable.filter((u) => u.shot === kind);
    if (ofKind.length && !ofKind.some((u) => used.has(u.id))) errors.push(`no ${kind} shot is used; use at least one of ${ofKind.map((u) => u.id).join(', ')}`);
  }
  for (const [u, count] of used) if (['screen', 'picture', 'model'].includes(ids.get(u)?.shot) && count > 2) errors.push(`${ids.get(u).shot} ${u} is used ${count} times; at most 2`);
  const total = script.chapters.reduce((s, c) => s + wordCount(c.narration), 0);
  if (total < targetWords * 0.75 || total > targetWords * 1.15) errors.push(`the narration has ${total} words; it must be between ${Math.round(targetWords * 0.8)} and ${Math.round(targetWords * 1.1)}`);
  const spokenText = norm(script.chapters.map((c) => c.narration).join(' '));
  for (const line of mustSay ?? []) if (!spokenText.includes(norm(line))) errors.push(`the narration must contain, word for word: "${line}"`);
  return errors;
}

/** The most chapters a film of this length has room for (one about every 8 s). */
export const maxChapters = (durationSec) => Math.max(4, Math.round(durationSec / 8));

function scriptPrompt({ kit, usable, story, durationSec, targetWords }) {
  const lines = usable.map((u) => `- ${u.id} [${u.shot}] ${u.title}. ${u.why}${u.seen ? ` On screen: ${u.seen}` : ''}${u.quote ? ` Source text: "${u.quote}"` : ''}${u.nodes ? ` Boxes: ${u.nodes.join('; ')}` : ''}`);
  const storyLines = Object.entries(story ?? {})
    .filter(([, v]) => typeof v === 'string' && v.trim())
    .map(([k, v]) => `- ${k}: ${plain(v).slice(0, k === 'notes' ? 3000 : 700)}`);
  const features = (kit.summary?.features ?? []).map((f) => `- ${plain(f.text)}`);
  return `You are writing the narration for a ${durationSec}-second launch video of a product (an app, a tool or a game). A voice will read it; the screen shows one shot per chapter.

Product: ${plain(kit.summary?.name)}
What it does: ${plain(kit.summary?.oneLine)}
Features from the README:
${features.join('\n') || '- (none)'}

What the maker told us (use it as written; never invent story details):
${storyLines.join('\n') || '- (nothing)'}

Shots you can use (id [kind] title, notes):
${lines.join('\n')}
Also: "title" (the product name and a tagline on screen) and "words" (a short line of large text, given in shot.words).

Return one JSON object, nothing else:
{"title":"product name","tagline":"up to 8 words","chapters":[{"narration":"what the voice says","shot":{"use":"component id | title | words","heading":"up to 6 words on screen, for fact, diagram, screen and picture shots (optional for pictures)","words":"for words shots: up to 12 words","highlight":["one word from words or heading"]}}]}

Rules:
- ${Math.max(6, Math.round(durationSec / 14))} to ${maxChapters(durationSec)} chapters, ${targetWords} words of narration in total (about ${WORDS_PER_SEC} words a second). Each chapter 10 to 45 words.
- ${usable.length <= maxChapters(durationSec) ? 'Use every shot listed above at least once.' : `There are more shots than chapters: choose the ${maxChapters(durationSec)} strongest and leave the rest out.`} A screen or picture at most twice. Put related shots next to each other.
- Use at least one shot of every kind listed (diagram, screen, picture, model, particles, logo). A model shot shows a 3D model from the product turning on screen: say what it is and what it does in the product. A diagram shot explains how the product is built or how it works: narrate it in the order its parts are listed, naming each part, so the parts appear as they are said.
- Tell it in this order: hook, what it is and who it is for, how it works or plays, how it is built, proof (facts), close on the name.
- Start with the strongest opening (a particles or logo shot if there is one, otherwise the most striking picture, otherwise "title"). End on the product name.
- A picture shot fills the screen: narrate what it shows, in the product's own voice, without inventing story details beyond the notes.
- Say only what the notes and source texts support. Never write a number, name, customer or result that is not in them.
- Plain spoken English: short sentences, no emoji, no markdown, no hype words. Talk to the viewer.
- The narration of a chapter must fit its shot: describe what is on screen while it is shown.${mustSayLines(story).map((l) => `\n- Say this word for word: "${l}"`).join('')}`;
}

// ---------------------------------------------------------------- voice
// loaded when a film is voiced, so the pure parts of this file can be checked without the AWS SDK installed
const pollySdk = () => import('@aws-sdk/client-polly');

async function speak(polly, text, voice) {
  const { SynthesizeSpeechCommand } = await pollySdk();
  const base = { Engine: 'neural', VoiceId: voice, Text: text, TextType: 'text' };
  const [audio, marks] = await Promise.all([
    polly.send(new SynthesizeSpeechCommand({ ...base, OutputFormat: 'mp3', SampleRate: '24000' })),
    polly.send(new SynthesizeSpeechCommand({ ...base, OutputFormat: 'json', SpeechMarkTypes: ['word'] })),
  ]);
  const mp3 = Buffer.from(await audio.AudioStream.transformToByteArray());
  const words = Buffer.from(await marks.AudioStream.transformToByteArray())
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((m) => m.type === 'word')
    .map((m) => ({ w: m.value, t: m.time / 1000 }));
  return { mp3, words };
}

async function durationOf(file) {
  const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  return Number(out.trim()) || 0;
}

// ---------------------------------------------------------------- palette
function hexToHsl(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  return { l, s };
}
export function paletteFrom(kit) {
  const colors = (kit.components.find((c) => c.kind === 'palette')?.colors ?? []).map((c) => c.value).filter((v) => /^#[0-9a-f]{6}$/i.test(v));
  const pal = {};
  const darks = colors.filter((c) => hexToHsl(c).l < 0.12 && hexToHsl(c).l > 0.01);
  if (darks.length) pal.bg = darks[0];
  const accents = colors.filter((c) => hexToHsl(c).s > 0.45 && hexToHsl(c).l > 0.5 && hexToHsl(c).l < 0.88).sort((a, b) => hexToHsl(b).s - hexToHsl(a).s);
  if (accents[0]) pal.accent = accents[0];
  if (accents[1]) pal.accent2 = accents[1];
  return pal;
}

// ---------------------------------------------------------------- timeline
/**
 * The punctuation right after word k in the chapter's narration. Polly's word marks carry the bare word,
 * so the narration text is walked to find what follows it.
 */
function spokenAfter(ch, k) {
  if (!ch.text) return '';
  if (!ch.offsets) {
    ch.offsets = [];
    let pos = 0;
    for (const w of ch.words) {
      const at = ch.text.indexOf(w.w, pos);
      const end = at < 0 ? pos : at + w.w.length;
      ch.offsets.push(end);
      pos = end;
    }
  }
  const end = ch.offsets[k];
  const m = /^[^\s\p{L}\p{N}]*/u.exec(ch.text.slice(end));
  return m ? m[0] : '';
}

/**
 * When each diagram step appears: at the first spoken word that names it (a word of 4+ letters from its labels),
 * otherwise spread evenly. Times never go backwards, and the last step lands 1.5 s before the shot ends.
 */
export function stepTimes(steps, ch, start, end) {
  if (!steps.length) return [];
  const spoken = ch.words.map((w) => ({ t: ch.start + w.t, n: norm(w.w) }));
  const first = start + 0.6;
  const last = Math.max(first, end - 1.5);
  const even = (i) => first + ((last - first) * i) / Math.max(1, steps.length - 1);
  let floor = first;
  return steps.map((s, i) => {
    const names = new Set(s.labels.flatMap((l) => norm(l).split(' ')).filter((w) => w.length >= 4));
    const hit = spoken.find((w) => w.t >= floor - 0.2 && names.has(w.n));
    const at = Math.min(last, Math.max(floor, hit ? hit.t - 0.15 : even(i)));
    floor = at + 0.25;
    return { step: s.step, at: Math.round(at * 100) / 100 };
  });
}

/** A quote for the screen: whole when short, otherwise cut at a word with an ellipsis. Table rows lose their bars. */
export function screenQuote(text, maxWords = 24) {
  const clean = plain(text).replace(/\s*\/\s*/g, ' / ').replace(/^\/\s*|\s*\/$/g, '');
  const parts = clean.includes(' / ') ? clean.split(' / ').filter(Boolean) : null;
  const joined = parts ? parts.slice(1).join(', ') : clean;
  const list = joined.split(/\s+/);
  return list.length <= maxWords ? joined : `${list.slice(0, maxWords).join(' ').replace(/[,;:]$/, '')}…`;
}

export const filmLength = (chapters) => {
  const last = chapters[chapters.length - 1];
  return Math.round((last.start + last.duration + OUTRO) * 10) / 10;
};

/**
 * When a chapter's shot is on screen. A short crossfade: the next shot starts fading in while this one fades out.
 * Without the overlap every cut dipped to the empty background for about 0.9 s (blank frames on a FindMyDeal sheet).
 */
export function shotWindow(chapters, i) {
  const ch = chapters[i];
  const next = chapters[i + 1];
  return { start: i === 0 ? 0 : ch.start - 0.55, end: next ? next.start - 0.1 : filmLength(chapters) };
}

/** What a designed scene gets as s.data, from the script and the kit. Words are in scene seconds. */
export function sceneData({ kit, script, chapters, i }) {
  const shot = script.chapters[i].shot;
  const c = kit.components.find((x) => x.id === shot.use);
  const { start, end } = shotWindow(chapters, i);
  const ch = chapters[i];
  const words = ch.words.map((w) => ({ w: w.w, t: Math.round((ch.start + w.t - start) * 100) / 100 }));
  const base = { duration: end - start, words };
  if (shot.use === 'title' || (!c && shot.use !== 'words')) return { ...base, kind: 'title', data: { heading: plain(script.title), text: plain(script.tagline), words } };
  if (shot.use === 'words') return { ...base, kind: 'words', data: { heading: plain(shot.words ?? ''), highlight: (shot.highlight ?? []).map(norm), words } };
  if (c?.kind === 'fact' && c.sources?.length) {
    const src = c.sources[0];
    return { ...base, kind: 'fact', data: { heading: plain(shot.heading ?? c.title), text: screenQuote(src.text), source: `${src.file}${src.line ? `, line ${src.line}` : ''}`, highlight: (shot.highlight ?? []).map(norm), words } };
  }
  return null;
}

/** Builds the engine timeline from the checked script and the spoken word times. Pure, so it can be checked locally. */
export function buildTimeline({ kit, kitJobId, collectJobId, script, chapters, palette, audioKey, scenes = {}, templates = {} }) {
  const byId = new Map(kit.components.map((c) => [c.id, c]));
  const events = [];
  const particles = [];
  const assets = { images: {}, svgs: {}, points: {}, diagrams: {}, models: {} };
  const words = [];
  const durationSec = filmLength(chapters);
  const sceneScripts = {};
  events.push({ id: 'bg', type: 'background', start: 0, end: durationSec });
  let phrase = -1;

  chapters.forEach((ch, i) => {
    const { start, end } = shotWindow(chapters, i);
    // captions come in phrases that never cross a sentence or a chapter: a new one after . ! ? , ; : (at 4+ words) or at 8 words
    phrase++;
    let inPhrase = 0;
    for (let k = 0; k < ch.words.length; k++) {
      const w = ch.words[k];
      const nextT = ch.words[k + 1]?.t;
      words.push({ w: w.w, t: ch.start + w.t, e: ch.start + Math.min(nextT ?? ch.duration, w.t + 0.9), p: phrase });
      inPhrase++;
      const text = spokenAfter(ch, k);
      if (/[.!?]/.test(text) || (/[,;:]/.test(text) && inPhrase >= 4) || inPhrase >= 8) {
        phrase++;
        inPhrase = 0;
      }
    }
    const shot = script.chapters[i].shot;
    const heading = shot.heading ? plain(shot.heading) : null;
    const c = byId.get(shot.use);
    const id = `ch${i + 1}`;
    // a designed scene replaces the plain layout of a text chapter
    const designedScene = scenes[i];
    const sd = designedScene ? sceneData({ kit, script, chapters, i }) : null;
    if (designedScene && sd) {
      sceneScripts[id] = { code: designedScene.code, data: sd.data, skill: designedScene.skill };
      events.push({ id, type: 'scene', start, end, scene: id });
      return;
    }
    // a scene template for a text chapter (the fast path)
    const tpl = templates[i];
    const td = tpl ? sceneData({ kit, script, chapters, i }) : null;
    if (tpl && td) {
      events.push({ id, type: 'template', start, end, template: tpl.template, opts: tpl.opts, data: td.data });
      return;
    }
    if (shot.use === 'title' || !c) {
      if (shot.use === 'words' && shot.words) {
        events.push({ id, type: 'words', start, end, size: 76, text: plain(shot.words), highlight: (shot.highlight ?? []).map((h) => norm(h)), reveal: 0.22 });
      } else {
        events.push({ id, type: 'title', start, end, y: 0.46, size: 104, kicker: null, text: plain(script.title), sub: plain(script.tagline) });
      }
      return;
    }
    if (c.kind === 'model') {
      const mid = `mdl_${c.id}`;
      assets.models[mid] = `${collectJobId}/${c.model.upload}`;
      events.push({ id, type: 'model', start, end, model: mid, rpm: 9, startAngle: 0.4 + (i % 3) * 1.1, elevation: 0.28 });
      if (heading) events.push({ id: `${id}h`, type: 'words', start: start + 0.75, end: end - 0.3, size: 58, y: 0.12, x: 0.07, align: 'left', text: heading, reveal: 0.14, shadow: true, highlight: (shot.highlight ?? []).map(norm) });
    } else if (c.kind === 'picture') {
      const img = `pic_${c.id}`;
      assets.images[img] = `${collectJobId}/${c.picture.upload}`;
      // each picture drifts its own way, so a run of pictures does not repeat one move
      const moves = [
        [1.0, 1.08, 0.45, 0.55],
        [1.08, 1.0, 0.55, 0.45],
        [1.02, 1.1, 0.5, 0.4],
        [1.1, 1.02, 0.4, 0.55],
      ];
      const [z0, z1, fx, fy] = moves[i % moves.length];
      events.push({ id, type: 'still', start, end, image: img, zoomFrom: z0, zoomTo: z1, focusX: fx, focusY: fy });
      if (heading) events.push({ id: `${id}h`, type: 'words', start: start + 0.75, end: end - 0.3, size: 58, y: 0.12, x: 0.07, align: 'left', text: heading, reveal: 0.14, shadow: true, highlight: (shot.highlight ?? []).map(norm) });
    } else if (c.kind === 'screen') {
      const img = `screen_${c.id}`;
      assets.images[img] = `${collectJobId}/${c.screen.screenshot}`;
      // the capture's pixel scale: 1.5 for a full-page shot, 1 for a frame kept from the load recording
      events.push({ id, type: 'screen', start, end, image: img, scale: c.screen.pixelScale ?? 1.5, from: 0, toFrac: 0.55, width: 0.64, y: 0.53 });
      if (heading) events.push({ id: `${id}h`, type: 'words', start: start + 0.75, end: end - 0.3, size: 46, y: 0.075, text: heading, reveal: 0.14, highlight: (shot.highlight ?? []).map(norm) });
    } else if (c.kind === 'diagram' && c.designed) {
      const did = `dia_${c.id}`;
      // designed in the film step (option 1): the file sits in the film's own folder
      assets.diagrams[did] = c.designedKey ?? `${kitJobId}/${c.designed}`;
      events.push({ id, type: 'designed', start, end, diagram: did, steps: stepTimes(c.design?.steps ?? [], ch, start, end) });
      events.push({ id: `${id}h`, type: 'words', start: start + 0.75, end: end - 0.3, size: 46, y: 0.06, text: heading ?? plain(c.title), reveal: 0.14 });
    } else if (c.kind === 'diagram') {
      const nodes = c.graph.nodes;
      const edges = c.graph.edges ?? [];
      // at most 10 boxes: those with edges first, so the picture keeps its connections
      const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
      const keep = [...nodes.filter((n) => linked.has(n.id)), ...nodes.filter((n) => !linked.has(n.id))].slice(0, 10);
      const keepIds = new Set(keep.map((n) => n.id));
      events.push({
        id,
        type: 'diagram',
        start,
        end,
        title: heading ?? plain(c.title),
        // labelOf again: kits made before the parser fix still carry shape brackets such as ([ ]) and ("...")
        nodes: keep.map((n) => ({ id: n.id, label: labelOf(String(n.label ?? n.id)) ?? n.id })),
        edges: edges.filter((e) => keepIds.has(e.from) && keepIds.has(e.to)).map((e) => ({ from: e.from, to: e.to })),
      });
    } else if (c.kind === 'fact') {
      const src = c.sources[0];
      events.push({ id, type: 'fact', start, end, value: heading ?? plain(c.title), size: 100, text: screenQuote(src.text), source: `${src.file}${src.line ? `, line ${src.line}` : ''}` });
    } else if (c.kind === 'point-set') {
      const pid = `pts_${c.id}`;
      assets.points[pid] = `${kitJobId}/kit/data/${c.id}.json`;
      particles.push({ target: pid, start: start + 0.2, end: end - 0.2, x: 0.5, y: 0.45, scale: 0.78, morph: Math.min(3.2, (end - start) / 3) });
      if (heading) events.push({ id: `${id}h`, type: 'title', start: start + Math.min(3, (end - start) / 3), end, y: 0.83, size: 64, text: heading });
    } else if (c.kind === 'svg-path') {
      const sid = `svg_${c.id}`;
      assets.svgs[sid] = `${kitJobId}/kit/data/${c.id}.json`;
      const pid = `pts_${c.id}`;
      assets.points[pid] = { fromImage: sid, count: 9000 };
      // a dark logo is drawn light on the dark film
      const morphEnd = start + Math.min(3.5, (end - start) * 0.45);
      particles.push({ target: pid, start: start + 0.2, end: morphEnd + 0.6, x: 0.5, y: 0.42, scale: 0.5, morph: morphEnd - start - 0.2 });
      events.push({ id, type: 'logo', start: morphEnd, end, image: sid, width: 0.22, x: 0.5, y: 0.42, tint: 'auto' });
      events.push({ id: `${id}h`, type: 'title', start: morphEnd + 0.3, end, y: 0.78, size: 70, text: heading ?? plain(script.title) });
    }
  });
  events.push({ id: 'captions', type: 'captions', start: 0, end: durationSec });
  return {
    version: 1,
    durationSec,
    fps: 30,
    width: 1920,
    height: 1080,
    font: 'Inter, "Helvetica Neue", Arial, sans-serif',
    palette,
    assets,
    particles,
    events,
    words,
    scenes: sceneScripts,
    audio: audioKey,
  };
}

// ---------------------------------------------------------------- the job
export async function runDirector({ job, keys, report, uploadUrls, downloadUrls }) {
  const kitJobId = job.input?.kitJobId ?? job.input?.sourceJobId;
  if (!kitJobId) throw new Error('The film job needs its kit.');
  const durationSec = Math.min(180, Math.max(30, Number(job.input?.durationSec ?? 90)));
  const maxCredits = Number(job.input?.maxCredits ?? 3);
  const voice = /^[A-Z][a-z]+$/.test(job.input?.voice ?? '') ? job.input.voice : 'Matthew';
  const story = job.input?.story ?? {};
  const event = (message) => report({ type: 'event', message }).catch(() => undefined);
  let credits = 0;
  const onUsage = async (usage) => {
    credits += usage.credits ?? 0;
    const answer = await report({ type: 'usage', usage });
    return answer?.continue !== false && credits < maxCredits;
  };

  const links = await downloadUrls(kitJobId, ['kit.json', 'choices.json']);
  const byName = Object.fromEntries(links.map((l) => [l.name, l.url]));
  if (!byName['kit.json']) throw new Error('The kit has no kit.json.');
  const kit = await fetchJson(byName['kit.json']);
  const choices = byName['choices.json'] ? await fetchJson(byName['choices.json']).catch(() => null) : null;
  const collectJobId = kit.sourceJobId;
  const { usable, grounding, chosen } = shotMenu(kit, choices?.chosen, durationSec);
  if (!usable.length) throw new Error('None of the chosen components can be shown yet.');
  // speech time is the film minus the lead-in, the outro and the pauses between chapters (about one chapter per 12 s)
  // 0.96: the first films at the full count ran 2 to 3 % over the asked length
  const targetWords = Math.round((durationSec - LEAD - OUTRO - GAP * (durationSec / 12)) * WORDS_PER_SEC * 0.96);
  await event(`director: ${usable.length} shots from ${chosen.length} chosen components, aiming at ${targetWords} words for ${durationSec} s`);

  const work = mkdtempSync(path.join(tmpdir(), 'direct-'));
  const palette = { bg: '#0b0a10', surface: '#15131d', text: '#f4f1ff', muted: '#a9a4bd', accent: '#a78bfa', accent2: '#5eead4', ...paletteFrom(kit) };
  const studioUsage = onUsage;

  // 1. the script
  const prompt = scriptPrompt({ kit, usable, story, durationSec, targetWords });
  const ctx = { durationSec, usable, grounding: `${grounding}\n${Object.values(story).filter((v) => typeof v === 'string').join('\n')}`, targetWords, mustSay: mustSayLines(story) };
  let script = null;
  let problems = [];
  let reply = await runKiro({ keys, prompt, model: MODEL, cwd: work, onUsage, step: 'script' });
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!reply.ok) throw new Error(`Kiro could not write the script: ${reply.error}`);
    const parsed = Script.safeParse(extractJson(reply.text));
    problems = parsed.success ? checkScript(parsed.data, ctx) : parsed.error.issues.slice(0, 12).map((i) => `${i.path.join('.')}: ${i.message}`);
    if (parsed.success && !problems.length) {
      script = parsed.data;
      break;
    }
    if (parsed.success && attempt === 1) {
      // second try still has problems: keep it only when they are about length or coverage, never about made-up numbers
      if (!problems.some((p) => /number|not a component|word for word|emoji/.test(p))) script = parsed.data;
      break;
    }
    if (attempt === 1 || credits >= maxCredits) break;
    await event(`director: script had ${problems.length} problems; asking once for a fix`);
    reply = await runKiro({ keys, prompt: `${prompt}\n\nYour previous reply had these problems. Return the corrected JSON object only:\n${problems.join('\n')}\n\nPrevious reply:\n${String(reply.text).slice(0, 14_000)}`, model: MODEL, cwd: work, onUsage, step: 'script-fix' });
  }
  if (!script) throw new Error(`The script did not pass its checks: ${problems.slice(0, 4).join('; ')}`);
  script.chapters = script.chapters.map((c) => ({ ...c, narration: plain(c.narration) }));
  await event(`director: script ready, ${script.chapters.length} chapters, ${script.chapters.reduce((s, c) => s + wordCount(c.narration), 0)} words${problems.length ? ` (kept with: ${problems.slice(0, 2).join('; ')})` : ''}`);

  // 2a. the diagrams the script uses are made now, while the voice is spoken (the script decides; only those are made)
  const diagramsReady = designDiagrams({ diagrams: usedDiagrams(kit, script), keys, work, palette, onUsage: studioUsage, uploadUrls, jobId: job.id, event }).catch(async (err) => {
    await event(`studio: diagrams skipped (${String(err instanceof Error ? err.message : err).slice(0, 120)})`);
    return {};
  });

  // 2. the voice, all chapters at once (a few at a time, to stay under Polly's request rate)
  const { PollyClient } = await pollySdk();
  // adaptive retries slow down on "Rate exceeded" instead of failing (8 requests at once were refused on the first game film)
  const polly = new PollyClient({ region: process.env.AWS_REGION || 'us-east-1', maxAttempts: 8, retryMode: 'adaptive' });
  const spoken = new Array(script.chapters.length);
  let next = 0;
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      while (next < script.chapters.length) {
        const i = next++;
        const { mp3, words } = await speak(polly, script.chapters[i].narration, voice);
        const file = path.join(work, `ch${String(i).padStart(2, '0')}.mp3`);
        writeFileSync(file, mp3);
        spoken[i] = { file, words, duration: await durationOf(file) };
      }
    })
  );
  let cursor = LEAD;
  const chapters = spoken.map((s, i) => {
    const ch = { start: Math.round(cursor * 100) / 100, duration: s.duration, words: s.words, text: script.chapters[i].narration };
    cursor += s.duration + GAP;
    return ch;
  });
  await event(`director: voice ${voice} spoke ${chapters.length} chapters in ${Math.round((Date.now() - t0) / 100) / 10}s; ${Math.round(cursor)} s of narration`);

  // one narration track, every chapter placed at its start time
  const wav = path.join(work, 'narration.wav');
  const inputs = spoken.flatMap((s) => ['-i', s.file]);
  const filter = `${spoken.map((_, i) => `[${i}:a]adelay=${Math.round(chapters[i].start * 1000)}:all=1[a${i}]`).join(';')};${spoken.map((_, i) => `[a${i}]`).join('')}amix=inputs=${spoken.length}:normalize=0:dropout_transition=0,apad=pad_dur=${OUTRO}[out]`;
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', filter, '-map', '[out]', '-ar', '48000', '-ac', '2', wav]);

  // 3. the studio: designed diagrams land on the kit components; text chapters get designed scenes
  const designed = await diagramsReady;
  for (const [id, d] of Object.entries(designed)) {
    const c = kit.components.find((x) => x.id === id);
    if (c) Object.assign(c, { designed: true, designedKey: d.key, design: { ...(c.design ?? {}), steps: d.steps, type: d.type } });
  }
  const sceneChapters = script.chapters
    .map((_, i) => ({ i, sd: sceneData({ kit, script, chapters, i }) }))
    .filter((x) => x.sd)
    .map(({ i, sd }) => ({ index: i, kind: sd.kind, duration: sd.duration, data: sd.data }));
  // text chapters get scene templates from one Kiro call (speed work); free-form artist scenes only when asked for
  const tStart = Date.now();
  const templates = await chooseTemplates({ chapters: sceneChapters, keys, work, onUsage: studioUsage, product: plain(script.title) }).catch(() => ruleTemplates(sceneChapters));
  await event(`studio: ${Object.keys(templates).length} text chapter(s) get scene templates (${[...new Set(Object.values(templates).map((x) => x.template))].join(', ')}) in ${Math.round((Date.now() - tStart) / 1000)} s`);
  const scenes = job.input?.heroScenes
    ? await designScenes({ chapters: sceneChapters, keys, work, palette, product: plain(script.title), onUsage: studioUsage, event }).catch(async (err) => {
        await event(`studio: scenes skipped (${String(err instanceof Error ? err.message : err).slice(0, 120)})`);
        return {};
      })
    : {};

  // 4. the timeline
  const timeline = buildTimeline({ kit, kitJobId, collectJobId, script, chapters, palette, audioKey: `${job.id}/narration.wav`, scenes, templates });
  writeFileSync(path.join(work, 'timeline.json'), JSON.stringify(timeline));
  writeFileSync(path.join(work, 'script.json'), JSON.stringify({ script, voice, chapters: chapters.map((c) => ({ start: c.start, duration: c.duration })) }, null, 2));
  const files = [
    ['narration.wav', 'audio/wav'],
    ['timeline.json', 'application/json'],
    ['script.json', 'application/json'],
  ];
  const { uploads } = await uploadUrls(files.map(([name, type]) => ({ name, type })));
  for (const u of uploads) {
    const res = await fetch(u.url, { method: 'PUT', headers: { 'content-type': u.contentType }, body: readFileSync(path.join(work, u.name)), signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`upload of ${u.name} answered ${res.status}`);
  }
  await event(`director: Kiro keys set aside: ${keyStatus(keys).setAside} of ${keyStatus(keys).total}, credits used ${Math.round(credits * 100) / 100}`);
  return { durationSec: timeline.durationSec, chapters: chapters.length, words: timeline.words.length, voice, credits: Math.round(credits * 1000) / 1000, script: { title: script.title, tagline: script.tagline } };
}
