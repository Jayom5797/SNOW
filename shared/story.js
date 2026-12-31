// The creator's story: the questions, the audiences, the looks, and the rules a script has to pass.
//
// The rule that matters: nothing about the creator may be made up. Every line of a script names where it came from: an answer the creator
// typed, a few lines of their code (quoted and checked), or their commit history (written by code, not by a model). checkScript refuses a
// line that claims a number, a feeling or an experience that its source does not hold. It cannot judge every sentence, so the creator also
// reads and approves each line before anything is made.

export const STORY_LIMITS = { answer: 600, line: 220, maxLines: 22, maxWords: 200, maxSeconds: 90, name: 60, endingLine: 120, link: 200 };

/** Asked one at a time, in this order. `part` is the scene the answer feeds. */
export const QUESTIONS = [
  { id: "who", part: "opening", text: "Who did you build it for, or what problem sparked it?", hint: "A person, a moment, an annoyance." },
  { id: "why", part: "why", text: "Why did you build this?", hint: "In your own words." },
  { id: "hard", part: "bug", text: "What was the hardest problem, the bug that fought back?", hint: "What went wrong." },
  { id: "failed", part: "bug", text: "What did you try that did not work?", optional: true },
  { id: "worked", part: "bug", text: "What finally worked?", optional: true },
  { id: "nearly", part: "bug", text: "What nearly made you give up?", optional: true },
  { id: "proud", part: "proud", text: "What are you proud of?" },
  { id: "before", part: "change", text: "What was it like before your project?", optional: true },
  { id: "after", part: "change", text: "And what is it like now?", optional: true },
  { id: "next", part: "next", text: "What is still unfinished? One honest line.", optional: true },
];
export const QUESTION_IDS = QUESTIONS.map((question) => question.id);

export const AUDIENCES = {
  family: { label: "For my family", guide: "The listener loves the creator and does not code. Everyday words, short sentences, what it means for a person. No technical terms." },
  recruiter: { label: "For a recruiter", guide: "The listener judges the creator's work quickly. Say what was built, the hard problem and how it was solved. Plain professional words, no hype." },
  developers: { label: "For other developers", guide: "The listener writes code. Keep the technical names, say what failed and why the fix works." },
};

export const VIBES = {
  "late-night": { label: "Late-night hacker", style: "cinematic", about: "Dark, neon, a slow pulse.", transition: { type: "fade", ms: 500 }, caption_style: "pop", skills: ["snow-paper-lantern"], look: "a dark night desk lit by one screen, deep blue with a neon accent, quiet and focused" },
  notebook: { label: "Calm notebook", style: "editorial", about: "Paper, ink, unhurried.", transition: { type: "fade", ms: 700 }, caption_style: "plain", skills: ["snow-ink-wash"], look: "a paper notebook with ink sketches and soft warm light, calm and hand drawn" },
  launch: { label: "Launch day", style: "playful", about: "Bright, quick, upbeat.", transition: { type: "slide", ms: 350 }, caption_style: "bold", skills: ["snow-mg-05-cel-boil"], look: "a bright launch morning with bold shapes and a warm sunrise, energetic" },
};

/** One follow-up per question, chosen by simple rules from what was typed. It only asks; it never suggests an answer. */
export function followUpFor(id, answer) {
  const text = String(answer ?? "").trim();
  if (!text) return null;
  const words = text.split(/\s+/).length;
  if (id === "next") return null;
  if (words < 6) return "Can you say a little more? One real moment or example helps.";
  if (id === "who" && !/\b(i|my|me|we|our|friend|mum|mom|dad|sister|brother|team|class|teacher|people|someone)\b/i.test(text)) return "Is there one person you had in mind?";
  if (id === "hard" && !/\b(when|because|but|until|after|error|bug|crash|fail)/i.test(text)) return "What did you see on screen when it went wrong?";
  if (id === "proud" && !/\b(because|since|now|finally)\b/i.test(text)) return "Why does that part matter to you?";
  return null;
}

/** Words a listener who does not code may not know, with an everyday phrase for each. */
export const PLAIN_WORDS = [
  ["repository", "project folder"], ["queue", "waiting line for jobs"], ["database", "organised store of information"], ["API", "way for programs to ask each other things"],
  ["server", "computer that answers requests"], ["frontend", "the part you see"], ["backend", "the part behind the scenes"], ["cache", "short term memory"], ["deploy", "put online"],
  ["deployed", "put online"], ["endpoint", "address a program can call"], ["latency", "waiting time"], ["authentication", "sign-in check"], ["asynchronous", "done in the background"],
  ["function", "small piece of instructions"], ["bug", "mistake in the program"], ["debugging", "hunting the mistake"], ["Lambda", "small program that runs when needed"],
];
/** Swaps technical words for everyday ones, once per word in a line, keeping a capital first letter. */
export function plainWords(text) {
  let out = String(text ?? "");
  for (const [word, plain] of PLAIN_WORDS) {
    const pattern = new RegExp(`\\b${word}(s?)\\b`, word === "API" || word === "Lambda" ? "" : "i");
    out = out.replace(pattern, (match, plural) => {
      const value = plural && !plain.includes(" ") ? `${plain}s` : plain;
      return /^[A-Z]/.test(match) && match !== "API" && match !== "APIs" ? value.charAt(0).toUpperCase() + value.slice(1) : value;
    });
  }
  return out;
}

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const squash = (value) => clean(value).toLowerCase();
const STOP = new Set("a an and are as at be been but by for from had has have he her his i in is it its me my of on or our she so that the their them then there they this to was we were what when which who with you your not no do did does how why it's i'm i've".split(" "));
const stems = (text) => (squash(text).match(/[a-z0-9']+/g) ?? []).filter((word) => !STOP.has(word) && word.length > 2).map((word) => word.slice(0, 5));
const numbers = (text) => String(text ?? "").match(/\d+(?:\.\d+)?/g) ?? [];
// Words that report a feeling or a turn of events. A line may use one only if the creator did.
const FEELINGS = ["frustrat", "proud", "excit", "scared", "afraid", "anxious", "stress", "cry", "cried", "tear", "love", "hate", "angry", "happy", "joy", "exhaust", "tired", "sleepless", "night", "weeks", "months", "days", "hours", "gave up", "give up", "quit", "almost", "finally", "dream", "struggl", "panic", "relief", "lonely", "obsess"];

/** A creator's answers, cleaned and limited. Unknown ids are dropped. */
export function cleanAnswers(answers) {
  const out = {};
  for (const id of QUESTION_IDS) {
    const text = clean(answers?.[id]).slice(0, STORY_LIMITS.answer);
    if (text) out[id] = text;
  }
  return out;
}

/** The questions that still need an answer before a script can be written. */
export const missingAnswers = (answers) => QUESTIONS.filter((question) => !question.optional && !cleanAnswers(answers)[question.id]).map((question) => question.id);

/** Checks a quote of the creator's code. `linesOf(path)` gives the file's lines, or null for a file that is not there. */
export function checkCodeSource(source, linesOf) {
  const path = typeof source?.path === "string" ? source.path : "";
  const lines = linesOf(path);
  if (!lines) return `the file "${path}" is not one of the files you were shown`;
  const { start_line: start, end_line: end } = source;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines.length || end - start > 30) return `lines ${start} to ${end} are not a valid range of up to 30 lines of ${path}`;
  const quote = squash(String(source.quote ?? "").replace(/(^|\n)\s*\d+: ?/g, "$1"));
  if (quote.length < 6) return "give a quote of at least 6 characters copied from those lines";
  if (!squash(lines.slice(start - 1, end).join(" ")).includes(quote)) return `the quote is not in lines ${start} to ${end} of ${path}`;
  return null;
}

/**
 * Checks the script a model wrote.
 * @param {{lines: Array}} input   each line: { part, text, source: { kind: "answer", id } | { kind: "code", path, start_line, end_line, quote } }
 * @param {{answers: object, linesOf: (path: string) => string[]|null}} options
 * @returns {{ok: true, lines: Array} | {ok: false, problems: string[]}}
 */
export function checkScript(input, { answers, linesOf = () => null }) {
  const said = cleanAnswers(answers);
  const source = Array.isArray(input?.lines) ? input.lines : [];
  const problems = [];
  const lines = [];
  if (source.length < 3 || source.length > STORY_LIMITS.maxLines) problems.push(`Write 3 to ${STORY_LIMITS.maxLines} lines (there are ${source.length}).`);
  const everything = squash(Object.values(said).join(" "));
  const PARTS = new Set([...QUESTIONS.map((question) => question.part), "claim"]);
  source.slice(0, STORY_LIMITS.maxLines).forEach((line, index) => {
    const where = `line ${index + 1}`;
    const text = clean(line?.text);
    const part = String(line?.part ?? "");
    if (!text || text.length > STORY_LIMITS.line) return problems.push(`${where}: text must be 1 to ${STORY_LIMITS.line} characters.`);
    if (/[\u2013\u2014]/.test(text)) return problems.push(`${where}: no long dashes. Use a comma or a full stop.`);
    if (!PARTS.has(part)) return problems.push(`${where}: part must be one of ${[...PARTS].join(", ")}.`);
    const from = line?.source ?? {};
    if (from.kind === "answer") {
      const answer = said[from.id];
      if (!answer) return problems.push(`${where}: there is no answer "${from.id}". Only use answers the creator gave.`);
      const extra = numbers(text).filter((number) => !numbers(answer).includes(number));
      if (extra.length) return problems.push(`${where}: the figures ${extra.join(", ")} are not in the answer "${from.id}".`);
      const feeling = FEELINGS.filter((word) => squash(text).includes(word) && !everything.includes(word));
      if (feeling.length) return problems.push(`${where}: the creator did not say "${feeling.join('", "')}". Do not add feelings or events.`);
      const mine = stems(text);
      const theirs = new Set(stems(answer));
      const shared = mine.filter((stem) => theirs.has(stem)).length;
      if (mine.length >= 3 && shared / mine.length < 0.34) return problems.push(`${where}: this says more than the answer "${from.id}" does. Stay close to the creator's words.`);
      lines.push({ part, text, source: { kind: "answer", id: from.id } });
      return undefined;
    }
    if (from.kind === "code") {
      const wrong = checkCodeSource(from, linesOf);
      if (wrong) return problems.push(`${where}: ${wrong}.`);
      const shown = linesOf(from.path).slice(from.start_line - 1, from.end_line).join(" ");
      const extra = numbers(text).filter((number) => !numbers(shown).includes(number));
      if (extra.length) return problems.push(`${where}: the figures ${extra.join(", ")} are not in the quoted lines.`);
      const feeling = FEELINGS.filter((word) => squash(text).includes(word) && !everything.includes(word));
      if (feeling.length) return problems.push(`${where}: a line about code must not add "${feeling.join('", "')}".`);
      lines.push({ part: "claim", text, source: { kind: "code", path: from.path, start_line: from.start_line, end_line: from.end_line, quote: clean(from.quote).slice(0, 200) } });
      return undefined;
    }
    return problems.push(`${where}: source.kind must be "answer" or "code".`);
  });
  const words = lines.reduce((sum, line) => sum + line.text.split(" ").length, 0);
  if (words > STORY_LIMITS.maxWords) problems.push(`The script has ${words} words. A 90 second video fits ${STORY_LIMITS.maxWords}. Cut it.`);
  if (problems.length) return { ok: false, problems };
  return { ok: true, lines };
}

/** The parts of a video in order, with the heading of each and how it is pictured. */
export const PARTS = [
  { id: "opening", title: "Who it's for", metaphor: "a desk at night with one lamp and a small figure the work is meant for", signature: "the lamp comes on and lights the figure", idea: "A quiet desk. The lamp switches on. The person or problem that sparked the project appears beside it." },
  { id: "why", title: "Why I built it", metaphor: "a spark turning into a small lantern", signature: "the spark drifts down and lights the lantern", idea: "Night sky, one spark. It travels to a lantern which starts to glow as the reason is told." },
  { id: "bug", title: "The bug that fought back", metaphor: "a small boat pushing through a storm of crossed lines to calm water", signature: "the tangled line untangles into one straight line", idea: "Tangled lines and a storm. Each attempt bounces off. The fix arrives and the line runs straight to calm water." },
  { id: "claim", title: "In the code", metaphor: "a magnifying glass over one page of a notebook", signature: "the glass slides over the line and it lights up", idea: "A window with the real line of code. A magnifier passes over it and the line lights up, with the file name under it." },
  { id: "proud", title: "What I'm proud of", metaphor: "a lighthouse built stone by stone", signature: "the lighthouse beam switches on and sweeps", idea: "A lighthouse stands complete. Its beam turns on and sweeps across the water." },
  { id: "change", title: "Before and after", metaphor: "the same shore under fog and then under a clear sky", signature: "the fog slides away from left to right", idea: "Left half foggy and grey, right half clear. A line sweeps across and clears the picture." },
  { id: "journey", title: "The journey", metaphor: "a route across a map with a few flags", signature: "the route draws itself from the first flag to the latest", idea: "A winding route draws itself. A flag pops up at each real milestone from the commit history." },
  { id: "next", title: "What's next", metaphor: "a boat leaving toward an island not yet drawn", signature: "the boat sails toward a dashed outline of an island", idea: "Calm water. The boat heads toward an island drawn only in dashed lines." },
  { id: "ending", title: "Made by", metaphor: "a signature written at the foot of a letter", signature: "a line draws itself under the name", idea: "A plain warm page. The photo or a small figure, the name, the creator's line and the link. A line draws under the name." },
];

const cut = (text, max) => (text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "")}...`);
/** A line may also be written on screen only when it is short: a sentence cut off in the middle looks broken, and the captions already show it. */
const SCREEN = 60;
const onScreen = (text) => (text.length <= SCREEN ? text : null);
const BUG_LABELS = { hard: "The problem", failed: "What did not work", worked: "What worked", nearly: "The low point" };
/** "First commit, 27 November 2026" from the full sentence that is spoken. */
const milestone = (sentence) => {
  const found = /^(First commit|Latest commit|Busiest week|Big rewrite)\D*?(\d{1,2} \w+ \d{4})/.exec(sentence);
  return found ? `${found[1]}, ${found[2]}` : cut(sentence, SCREEN);
};

/** The ending the creator signs. Only a https link is kept. */
export function cleanSignature(value) {
  const name = clean(value?.name).slice(0, STORY_LIMITS.name);
  const line = clean(value?.line).slice(0, STORY_LIMITS.endingLine);
  const link = clean(value?.link).slice(0, STORY_LIMITS.link);
  return { name, line, link: /^https:\/\/[^\s"'<>]+$/.test(link) ? link : "" };
}

/**
 * The tour scenes of an approved script: one scene per part that has lines, plus the journey (from history) and the signed ending.
 * Words on screen are only the headings and short cuts of the approved lines.
 * @returns {Array} tour scenes keyed scene-1, scene-2, ...
 */
export function scenesOfStory({ lines, signature, journey = [], vibe = "notebook" }) {
  const look = VIBES[vibe] ?? VIBES.notebook;
  const sign = cleanSignature(signature);
  const byPart = new Map();
  for (const line of lines ?? []) byPart.set(line.part, [...(byPart.get(line.part) ?? []), line]);
  if (journey.length >= 2) byPart.set("journey", journey.map((text) => ({ part: "journey", text, source: { kind: "history" } })));
  if (sign.name) byPart.set("ending", [{ part: "ending", text: clean(`${sign.line || "Thank you for watching."} I'm ${sign.name}.`), source: { kind: "creator" } }]);
  const scenes = [];
  for (const part of PARTS) {
    const own = byPart.get(part.id);
    if (!own?.length) continue;
    const notes = own.map((line) => line.text).join(" ");
    const seconds = Math.min(Math.max(Math.ceil(notes.split(/\s+/).length / 2.6) + 1, 5), 20);
    const facts = { title: part.title };
    if (part.id === "claim") Object.assign(facts, { file: own[0].source.path ?? "", lines: own[0].source.quote ? [cut(own[0].source.quote, 70)] : [] });
    else if (part.id === "journey") facts.stops = own.map((line) => milestone(line.text));
    else if (part.id === "ending") Object.assign(facts, { title: sign.name, caption: sign.line, link: sign.link.replace(/^https:\/\//, "") });
    else if (part.id === "bug") facts.stops = [...new Set(own.map((line) => BUG_LABELS[line.source.id]).filter(Boolean))];
    else if (onScreen(own[0].text)) facts.caption = own[0].text;
    scenes.push({
      key: `scene-${scenes.length + 1}`,
      title: part.title,
      notes: cut(notes, 1900),
      recording: null,
      diagram_id: null,
      highlights: [],
      layers: [],
      duration_ms: seconds * 1000,
      plan: { idea: `${part.idea} The mood is ${look.look}.`.slice(0, 400), skills: look.skills, facts, metaphor: part.metaphor, signature: part.signature },
    });
  }
  // The planned lengths stay within the 90 second limit: the longest scene gives up a second at a time, none below 5 seconds.
  const total = () => scenes.reduce((sum, scene) => sum + scene.duration_ms, 0);
  while (total() > STORY_LIMITS.maxSeconds * 1000) {
    const longest = scenes.reduce((a, b) => (b.duration_ms > a.duration_ms ? b : a));
    if (longest.duration_ms <= 5000) break;
    longest.duration_ms -= 1000;
  }
  return scenes;
}

/** The whole draft of a story's tour. `story` holds only what viewers may see: the signed ending, the look and the claims traced to code. */
export function contentOfStory({ lines, signature, journey, vibe = "notebook", audience = "family", repo = null }) {
  const look = VIBES[vibe] ?? VIBES.notebook;
  const sign = cleanSignature(signature);
  const claims = repo
    ? (lines ?? [])
        .filter((line) => line.source?.kind === "code")
        .slice(0, 6)
        .map((line) => ({ text: line.text, path: line.source.path, url: `https://github.com/${repo.owner}/${repo.name}/blob/${repo.commit}/${encodeURI(line.source.path)}#L${line.source.start_line}-L${line.source.end_line}` }))
    : [];
  return {
    schema: 2,
    scenes: scenesOfStory({ lines, signature, journey, vibe }),
    transition: look.transition,
    caption_style: look.caption_style,
    style: { id: look.style, chosen_by: "creator" },
    story: { vibe: VIBES[vibe] ? vibe : "notebook", audience: AUDIENCES[audience] ? audience : "family", ...(sign.name ? { name: sign.name } : {}), ...(sign.line ? { line: sign.line } : {}), ...(sign.link ? { link: sign.link } : {}), ...(claims.length ? { claims } : {}) },
  };
}

/** Problems of the public `story` of a tour draft, as { path, message }. */
export function checkPublicStory(value) {
  const errors = [];
  const bad = (path, message) => errors.push({ path, message });
  if (!value || typeof value !== "object" || Array.isArray(value)) return [{ path: "story", message: "The story must be an object." }];
  for (const key of Object.keys(value)) if (!["vibe", "audience", "name", "line", "link", "claims"].includes(key)) bad(`story.${key}`, "Unknown property.");
  if (!VIBES[value.vibe]) bad("story.vibe", "The vibe is not one of the three.");
  if (!AUDIENCES[value.audience]) bad("story.audience", "The audience is not one of the three.");
  for (const [key, max] of [["name", STORY_LIMITS.name], ["line", STORY_LIMITS.endingLine], ["link", STORY_LIMITS.link]]) if (value[key] !== undefined && (typeof value[key] !== "string" || value[key].length > max)) bad(`story.${key}`, `Must be at most ${max} characters.`);
  if (value.link !== undefined && !/^https:\/\//.test(String(value.link))) bad("story.link", "The link must start with https://.");
  if (value.claims !== undefined && (!Array.isArray(value.claims) || value.claims.length > 6 || value.claims.some((claim) => typeof claim?.text !== "string" || claim.text.length > STORY_LIMITS.line || typeof claim.path !== "string" || !String(claim.url).startsWith("https://github.com/")))) bad("story.claims", "A claim has a text, a file and a GitHub address.");
  return errors;
}
