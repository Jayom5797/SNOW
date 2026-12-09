// The transcribe_scene job: one finished recording -> a transcript row the creator can correct.
import { must } from "./data.js";
import { UserError } from "./limits.js";
import { buildTranscript } from "./transcript.js";
import { TRANSCRIBE_LANGUAGE } from "./transcribe.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Rows are written as the job's owner, found from the job row, never from job input. The
// recording is looked up by id AND owner, so a job can only transcribe its owner's recording.
export async function transcribeScene({ client, job, report, transcriber }) {
  const recordingId = job.input?.recording_id;
  if (typeof recordingId !== "string" || !UUID.test(recordingId)) throw new UserError("Choose a saved recording to transcribe.");
  const recording = must(await client.from("recordings").select("id,owner_id,status,duration_ms").eq("id", recordingId).eq("owner_id", job.owner_id).maybeSingle(), "load recording");
  if (!recording) throw new UserError("That recording wasn't found.");
  if (recording.status !== "ready") throw new UserError("That recording hasn't finished uploading.");
  if (!transcriber) throw new Error("No transcriber is configured.");

  await report(15, "Turning speech into text");
  let items;
  try {
    items = await transcriber.transcribe({ key: `recordings/${recording.owner_id}/${recording.id}`, durationMs: recording.duration_ms ?? 0 });
  } catch (error) {
    const reason = error?.Reason ?? error?.name;
    if (reason === "audioTooShort") throw new UserError("The recording is too short to transcribe.");
    if (reason === "unsupportedAudioFormat" || reason === "invalidAudio") throw new UserError("The recording couldn't be read. Record it again.");
    throw error;
  }
  await report(80, "Saving the transcript");
  const transcript = buildTranscript(items);
  if (transcript.words.length === 0) throw new UserError("No speech was found in this recording. Check your microphone and record it again.");

  must(await client.from("transcripts").delete().eq("recording_id", recording.id).eq("owner_id", job.owner_id), "replace old transcript");
  const saved = must(
    await client
      .from("transcripts")
      .insert({ owner_id: job.owner_id, recording_id: recording.id, language: TRANSCRIBE_LANGUAGE, engine: transcriber.engine, words: transcript.words, segments: transcript.segments })
      .select("id")
      .single(),
    "save transcript",
  );
  return { transcript_id: saved.id, words: transcript.words.length, segments: transcript.segments.length };
}
