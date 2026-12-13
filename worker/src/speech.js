// Text to speech. In the cloud this is Amazon Polly (neural voices): one request for the audio (MP3) and one for the speech
// marks, which say when each word and sentence starts, so captions and highlights can follow the voice. Locally there is no such
// service, so a clearly labelled stand-in gives a silent MP3 of a plausible length and evenly spaced words.
import { PollyClient, SynthesizeSpeechCommand } from "@aws-sdk/client-polly";
import { silentMp3 } from "./mp3.js";
const SPEECH_WORDS_PER_SECOND = 2.6;
async function readBytes(stream) {
  return Buffer.from(await stream.transformToByteArray());
}
/** Polly's speech marks arrive as one JSON object per line. */
export function parseMarks(text) {
  return String(text)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter((mark) => mark && Number.isFinite(mark.time) && typeof mark.value === "string" && (mark.type === "word" || mark.type === "sentence"));
}
export function createSpeaker({ region, enabled = true } = {}) {
  if (enabled) {
    const client = new PollyClient({ region });
    return {
      engine: "polly-neural",
      async speak({ text, voice }) {
        const common = { Engine: "neural", Text: text, TextType: "text", VoiceId: voice, LanguageCode: undefined };
        const [audio, marks] = await Promise.all([
          client.send(new SynthesizeSpeechCommand({ ...common, OutputFormat: "mp3", SampleRate: "24000" })),
          client.send(new SynthesizeSpeechCommand({ ...common, OutputFormat: "json", SpeechMarkTypes: ["word", "sentence"] })),
        ]);
        return { audio: await readBytes(audio.AudioStream), marks: parseMarks((await readBytes(marks.AudioStream)).toString("utf8")) };
      },
    };
  }
  return {
    engine: "local-test",
    async speak({ text }) {
      const words = text.split(/\s+/).filter(Boolean);
      const step = 1000 / SPEECH_WORDS_PER_SECOND;
      const marks = [];
      let sentenceStart = 0;
      words.forEach((word, i) => {
        if (i === sentenceStart) marks.push({ time: Math.round(i * step), type: "sentence", value: words.slice(i).join(" ").split(/(?<=[.!?])\s/)[0] });
        marks.push({ time: Math.round(i * step), type: "word", value: word.replace(/[.,!?;:]+$/, "") });
        if (/[.!?]$/.test(word)) sentenceStart = i + 1;
      });
      return { audio: silentMp3(words.length * step + 400), marks };
    },
  };
}
