// Sends a 5-token prompt to each model id to see which ones this account may call.
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { fromIni } from "@aws-sdk/credential-providers";

const client = new BedrockRuntimeClient({ region: "us-east-1", credentials: fromIni({ profile: "codenarrate" }) });
for (const id of process.argv.slice(2)) {
  try {
    const r = await client.send(new ConverseCommand({ modelId: id, messages: [{ role: "user", content: [{ text: "Say ok." }] }], inferenceConfig: { maxTokens: 5 } }));
    console.log("OK  ", id, JSON.stringify(r.usage));
  } catch (error) {
    console.log("FAIL", id, `${error.name}: ${error.message.slice(0, 140)}`);
  }
}
