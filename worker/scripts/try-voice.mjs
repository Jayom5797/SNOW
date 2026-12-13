// Dev tool: asks the real Amazon Polly for a short line in each voice the app offers, and checks the audio and the marks.
// Costs a fraction of a cent. Run: AWS_PROFILE=codenarrate node scripts/try-voice.mjs
import { createSpeaker } from "../src/speech.js";
import { mp3DurationMs } from "../src/mp3.js";
import { transcriptFromMarks } from "../src/synthesize-scene.js";
import { AI_VOICES } from "../../shared/voices.js";
const speaker = createSpeaker({ region: "us-east-1" });
const text = "The upload returns at once. The cleaning runs in the background, and the report appears when it is ready.";
for (const voice of AI_VOICES) {
  try {
    const { audio, marks } = await speaker.speak({ text, voice: voice.id });
    const ms = mp3DurationMs(audio);
    const t = transcriptFromMarks(marks, ms ?? 0);
    console.log(`${voice.id}: ${audio.length} bytes, ${ms} ms, ${t.words.length} words, ${t.segments.length} sentences, last word ends ${t.words.at(-1)?.e}`);
  } catch (error) {
    console.log(`${voice.id}: FAILED ${error.name}: ${error.message}`);
  }
}
