// The story being told, kept on this device until the video is made. The answers are personal, so they are not sent anywhere except with
// the one request that writes the script, and only the approved lines become part of the tour.
import { QUESTIONS, cleanAnswers, followUpFor, plainWords } from "../../../shared/story.js";

const KEY = "snow.story";
export const emptyStory = () => ({ repositoryId: "", answers: {}, skipped: [], asked: [], audience: "family", vibe: "notebook", plain: false, signature: { name: "", line: "", link: "" }, journey: [], jobId: null, lines: null, tourId: null });

export function loadStory(storage = window.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? "null");
    return saved && typeof saved === "object" ? { ...emptyStory(), ...saved } : emptyStory();
  } catch {
    return emptyStory();
  }
}
export function saveStory(story, storage = window.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(story));
  } catch {
    /* a full or blocked storage keeps the story for this visit only */
  }
}
export function clearStory(storage = window.localStorage) {
  storage.removeItem(KEY);
}

/**
 * What the chat asks now: a follow-up to the last answer, else the first question with no answer that was not skipped, else null.
 * @returns {{question: object, followUp: string|null}|null}
 */
export function nextAsk(story) {
  for (const question of QUESTIONS) {
    const answer = story.answers[question.id];
    if (answer) {
      const followUp = story.asked.includes(question.id) ? null : followUpFor(question.id, answer);
      if (followUp) return { question, followUp };
    } else if (!story.skipped.includes(question.id)) return { question, followUp: null };
  }
  return null;
}

/** The story after the person replied. A follow-up reply is added to the same answer. */
export function reply(story, ask, text) {
  const value = String(text ?? "").trim();
  if (!ask || !value) return story;
  const id = ask.question.id;
  const answers = cleanAnswers({ ...story.answers, [id]: ask.followUp ? `${story.answers[id]} ${value}` : value });
  return { ...story, answers, asked: ask.followUp ? [...story.asked, id] : story.asked, lines: null };
}
/** Skip an optional question, or say the answer is enough instead of replying to a follow-up. */
export function skip(story, ask) {
  if (!ask) return story;
  const id = ask.question.id;
  if (ask.followUp) return { ...story, asked: [...story.asked, id] };
  return ask.question.optional ? { ...story, skipped: [...story.skipped, id] } : story;
}
/** Change an earlier answer. An empty answer asks the question again. */
export function changeAnswer(story, id, text) {
  const answers = { ...story.answers };
  if (String(text).trim()) answers[id] = text;
  else delete answers[id];
  return { ...story, answers: cleanAnswers(answers), skipped: story.skipped.filter((item) => item !== id), lines: null };
}

/** A line the person rewrote is theirs: it is no longer presented as checked against the code. */
export function editLine(lines, index, text) {
  return lines.map((line, i) => (i === index ? { ...line, text: String(text).slice(0, 220), source: line.source.kind === "code" ? { kind: "creator" } : line.source } : line));
}
/** The lines as they will be said: in everyday words when that was asked. */
export const linesToSay = (story) => (story.lines ?? []).filter((line) => line.text.trim()).map((line) => (story.plain ? { ...line, text: plainWords(line.text) } : line));