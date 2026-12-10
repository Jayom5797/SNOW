import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";

// The model every agent uses until it is changed. One place, so changing it is one line.
export const MODEL_ID = process.env.AGENT_MODEL_ID || "us.amazon.nova-pro-v1:0";

/** A function that sends one Converse request. Credentials come from the Lambda's role. */
export function createBedrock({ region } = {}) {
  const client = new BedrockRuntimeClient({ region });
  return (request) => client.send(new ConverseCommand(request));
}
