import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";

// The model every agent uses until it is changed. One place, so changing it is one line.
export const MODEL_ID = process.env.AGENT_MODEL_ID || "us.amazon.nova-pro-v1:0";
// Video plans have many rules to keep at once (lengths, word counts, quotes), so they use a stronger model than the quick diagram and
// chat runs. With none set they use the same model as everything else.
export const STORYBOARD_MODEL_ID = process.env.STORYBOARD_MODEL_ID || MODEL_ID;

/** A function that sends one Converse request. Credentials come from the Lambda's role. */
export function createBedrock({ region } = {}) {
  const client = new BedrockRuntimeClient({ region });
  return (request) => client.send(new ConverseCommand(request));
}
