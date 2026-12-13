// The synthesize_scene job: the script of one scene -> a made voice (an MP3 in storage, a recording row) and a transcript that
// lines up with it. The scene must be in the creator's own draft (found by the job's owner). The words are the script the page sent
// with the job, or the scene's notes when none was sent; either way they are the creator's own text, limited in length.
import { randomUUID } from "node:crypto";
import { must } from "./data.js";
import { UserError } from "./limits.js";
import { mp3DurationMs } from "./mp3.js";
import { isVoice, MAX_SCRIPT_CHARS } from "../../shared/voices.js";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCENE_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const MAX_MS = 5 * 60 * 1000;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (value) => String(value ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim();
/** Words with start and end, and sentence segments, from Polly's speech marks. `durationMs` closes the last one. */
export function transcriptFromMarks(marks, durationMs) {
  const words = [];
  const sentences = [];
  for (const mark of marks) {
    if (mark.type === "word") words.push({ w: mark.value, s: Math.round(mark.time) });
    else sentences.push({ start_ms: Math.round(mark.time), text: mark.value });
  }
  words.forEach((word, i) => {
    const next = words[i + 1]?.s ?? durationMs;
    word.e = Math.max(Math.min(next - 40, durationMs), word.s);
  });
  const segments = sentences.map((sentence, i) => ({ start_ms: sentence.start_ms, end_ms: Math.max(sentences[i + 1]?.start_ms ?? durationMs, sentence.start_ms), text: sentence.text }));
  return { words, segments };
}
export async function synthesizeScene({ client, storage, job, report, speaker }) {
  const { tour_id: tourId, scene_key: sceneKey, voice } = job.input ?? {};
  if (typeof tourId !== "string" || !UUID.test(tourId) || typeof sceneKey !== "string" || !SCENE_KEY.test(sceneKey)) throw new UserError("Choose a scene of one of your tours.");
  if (!isVoice(voice)) throw new UserError("Choose one of the voices in the list.");
  if (!speaker) throw new Error("No speech service is configured.");
  const draft = must(await client.from("tour_drafts").select("content").eq("tour_id", tourId).eq("owner_id", job.owner_id).maybeSingle(), "load draft");
  if (!draft) throw new UserError("That tour wasn't found.");
  const scene = (draft.content?.scenes ?? []).find((item) => item.key === sceneKey);
  if (!scene) throw new UserError("That scene isn't in the tour any more.");
  // The page sends the script it shows (the draft saves a moment after typing); the draft's own text is used when none is sent.
  const text = clean(typeof job.input?.script === "string" ? job.input.script : scene.notes);
  if (!text) throw new UserError("This scene has no script yet. Write what the voice should say, then try again.");
  if (text.length > MAX_SCRIPT_CHARS) throw new UserError(`The script is ${text.length} characters. A made voice can read at most ${MAX_SCRIPT_CHARS}. Shorten it.`);
  await report(20, "Making the voice");
  const { audio, marks } = await speaker.speak({ text, voice });
  if (!audio?.length) throw new Error("The speech service returned no audio.");
  const lastMark = marks[marks.length - 1]?.time ?? 0;
  const durationMs = Math.min(mp3DurationMs(audio) ?? lastMark + 600, MAX_MS);
  if ((mp3DurationMs(audio) ?? 0) > MAX_MS) throw new UserError("That script would take more than five minutes to say. Shorten it.");
  await report(70, "Saving the voice");
  const id = randomUUID();
  await storage.put(`recordings/${job.owner_id}/${id}`, audio, "audio/mpeg");
  const inserted = await client.from("recordings").insert({ id, owner_id: job.owner_id, tour_id: tourId, scene_key: sceneKey, kind: "audio", mime: "audio/mpeg", status: "ready", size_bytes: audio.length, duration_ms: durationMs });
  if (inserted.error) throw new Error(`save recording: ${inserted.error.message}`);
  const transcript = transcriptFromMarks(marks, durationMs);
  const saved = await client.from("transcripts").insert({ owner_id: job.owner_id, recording_id: id, language: "en", engine: speaker.engine, words: transcript.words, segments: transcript.segments });
  if (saved.error) {
    await client.from("recordings").delete().eq("id", id);
    throw new Error(`save transcript: ${saved.error.message}`);
  }
  return { recording_id: id, duration_ms: durationMs, voice, words: transcript.words.length };
}
