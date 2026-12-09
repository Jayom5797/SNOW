// Speech to text. In the cloud this is Amazon Transcribe's synchronous API (TranscribeAudio):
// one request with the audio's S3 location, and the transcript with a time for every word comes
// back in the response. There is no job to poll. Locally there is no such service, so a clearly
// labelled stand-in returns placeholder words, which lets the rest of the flow be tested.
import { TranscribeAudioCommand, TranscribeClient } from "@aws-sdk/client-transcribe";

export const TRANSCRIBE_LANGUAGE = "en";

export function createTranscriber({ bucket, region } = {}) {
  if (bucket) {
    const client = new TranscribeClient({ region });
    return {
      engine: "transcribe",
      async transcribe({ key, durationMs }) {
        const response = await client.send(new TranscribeAudioCommand({ Media: { MediaFileUri: `s3://${bucket}/${key}` }, Language: TRANSCRIBE_LANGUAGE }));
        return response.TranscriptResponse?.Results?.Items ?? [];
      },
    };
  }
  return {
    engine: "local-test",
    // Placeholder words spread over the recording's length, so timing-based features have data.
    async transcribe({ durationMs }) {
      const words = "This is a local test transcript. It is not your speech. The real service runs in the cloud.".split(" ");
      const step = Math.max(Math.floor(durationMs / words.length), 100) / 1000;
      return words.flatMap((content, index) => {
        const start = index * step;
        const bare = content.replace(/[.]$/, "");
        const items = [{ Content: bare, StartTime: start, EndTime: start + step * 0.8 }];
        if (bare !== content) items.push({ Content: ".", Type: "punctuation" });
        return items;
      });
    },
  };
}
