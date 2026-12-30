import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";

// The model every agent uses until it is changed. One place, so changing it is one line.
export const MODEL_ID = process.env.AGENT_MODEL_ID || "us.amazon.nova-pro-v1:0";
// Video plans have many rules to keep at once (lengths, word counts, quotes), so they use a stronger model than the quick diagram and
// chat runs. With none set they use the same model as everything else.
export const STORYBOARD_MODEL_ID = process.env.STORYBOARD_MODEL_ID || MODEL_ID;

/** A function that sends one Converse request. Credentials come from the Lambda's role. */
const BUSY = new Set(["ServiceUnavailableException", "ThrottlingException", "ModelTimeoutException", "InternalServerException", "ModelNotReadyException"]);
/** Calls `send` again, with a growing wait, when the model service says it is busy. Anything else is raised at once. */
export async function withRetries(send, { waits = [2000, 6000, 15000], sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (!BUSY.has(error?.name) || attempt >= waits.length) throw error;
      await sleep(waits[attempt]);
    }
  }
}
export function createBedrock({ region } = {}) {
  const client = new BedrockRuntimeClient({ region });
  return (request) => withRetries(() => client.send(new ConverseCommand(request)));
}
