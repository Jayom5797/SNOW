// A client for the scene checker Lambda (exporter/src/check-lambda.mjs): sends the file a model wrote and the facts the scene may show,
// and gets back the problems to hand to the model, or the compiled code. The checker is deployed with the worker (infra/lib/worker-stack.ts)
// and its name reaches the worker as SCENE_CHECKER_FUNCTION.
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";

export function createSceneChecker({ functionName, region }) {
  if (!functionName) return null;
  const lambda = new LambdaClient({ region });
  return async function check({ code, facts, images, frames, keep }) {
    const reply = await lambda.send(new InvokeCommand({ FunctionName: functionName, Payload: Buffer.from(JSON.stringify({ code, facts, images, frames, keep })) }), { abortSignal: AbortSignal.timeout(170_000) });
    const text = reply.Payload ? Buffer.from(reply.Payload).toString("utf8") : "";
    // A crash or a timeout of the checker is OUR failure, not a problem with the scene: it is raised, so the run ends and the alarm fires.
    if (reply.FunctionError) throw new Error(`The scene checker failed (${reply.FunctionError}): ${text.slice(0, 300)}`);
    let answer;
    try {
      answer = JSON.parse(text);
    } catch {
      throw new Error(`The scene checker answered with something unreadable: ${text.slice(0, 200)}`);
    }
    if (answer.stage === "refused") throw new Error(`The scene checker refused the request: ${answer.error}`);
    return { ok: Boolean(answer.ok), problems: Array.isArray(answer.problems) ? answer.problems : [], js: answer.js ?? null, stage: answer.stage };
  };
}
