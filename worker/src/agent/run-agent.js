// The run_agent job: one pass of an agent over one imported repository. It records the run and
// every step, stops cleanly at the loop's limits, and leaves only pending suggestions behind.
import { must } from "../data.js";
import { JobCancelled } from "../import-repo.js";
import { UserError } from "../limits.js";
import { MODEL_ID } from "./bedrock.js";
import { DEFAULT_LIMITS, estimateCost, runAgentLoop } from "./loop.js";
import { tourBuilderSystemPrompt } from "./prompts.js";
import { createTourBuilderTools } from "./tools.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const GOAL_MAX = 500;
const STATUS_FOR = { finished: "succeeded", step_limit: "stopped", token_limit: "stopped", time_limit: "stopped", cancelled: "cancelled", error: "failed" };
const STOP_SENTENCE = {
  step_limit: "The agent used all of its steps before it finished.",
  token_limit: "The agent reached its size limit before it finished.",
  time_limit: "The agent ran out of time before it finished.",
};
const clip = (text, length) => String(text ?? "").slice(0, length);

export async function runAgent({ client, storage, job, report, bedrock, limits = {} }) {
  const { agent, repository_id: repositoryId, goal: rawGoal } = job.input ?? {};
  if (agent !== "tour_builder") throw new UserError("That kind of agent isn't available yet.");
  const goal = typeof rawGoal === "string" ? rawGoal.trim() : "";
  if (!goal || goal.length > GOAL_MAX) throw new UserError(`Describe what the tour should explain, in 1 to ${GOAL_MAX} characters.`);
  if (typeof repositoryId !== "string" || !UUID.test(repositoryId)) throw new UserError("Choose one of your imported repositories.");
  if (!bedrock) throw new UserError("The Tour Builder runs in the deployed app. It isn't available on this machine.");

  // Found by id AND owner: a job can only look at its owner's repository.
  const repository = must(await client.from("repositories").select("id,github_owner,github_name").eq("id", repositoryId).eq("owner_id", job.owner_id).maybeSingle(), "load repository");
  if (!repository) throw new UserError("That repository wasn't found.");
  const snapshot = must(await client.from("snapshots").select("id,file_count").eq("repository_id", repositoryId).eq("owner_id", job.owner_id).eq("status", "ready").order("completed_at", { ascending: false }).limit(1).maybeSingle(), "load snapshot");
  if (!snapshot) throw new UserError("That repository has no finished import yet.");

  const effective = { ...DEFAULT_LIMITS, ...limits };
  const run = must(
    await client
      .from("agent_runs")
      .insert({ owner_id: job.owner_id, job_id: job.id, agent, repository_id: repository.id, snapshot_id: snapshot.id, goal, model: MODEL_ID, limits: effective })
      .select("id")
      .single(),
    "create the run",
  );

  let suggestions = 0;
  let stepNumber = 0;
  const { tools } = await createTourBuilderTools({
    client,
    storage,
    snapshotId: snapshot.id,
    onProposal: async ({ target, title, proposal }) => {
      must(await client.from("agent_suggestions").insert({ run_id: run.id, owner_id: job.owner_id, target, title, proposal }), "save the suggestion");
      suggestions += 1;
    },
  });

  await report(5, "The Tour Builder is reading the code");
  const result = await runAgentLoop({
    converse: bedrock,
    model: MODEL_ID,
    system: tourBuilderSystemPrompt({ repositoryName: `${repository.github_owner}/${repository.github_name}`, fileCount: snapshot.file_count ?? 0 }),
    goal,
    tools,
    limits,
    // The job row is the cancel switch: the creator's cancel sets its status.
    isCancelled: async () => {
      const row = must(await client.from("jobs").select("status").eq("id", job.id).maybeSingle(), "check for cancel");
      return row?.status === "cancelled";
    },
    onStep: async (step) => {
      stepNumber += 1;
      must(
        await client.from("agent_steps").insert({
          run_id: run.id,
          owner_id: job.owner_id,
          step_no: step.step,
          kind: step.kind,
          tool: step.tool ?? null,
          input: step.input === undefined ? null : clip(step.input, 4000),
          output: step.output === undefined ? null : clip(step.output, 4000),
          is_error: Boolean(step.isError),
          input_tokens: step.inputTokens ?? null,
          output_tokens: step.outputTokens ?? null,
          latency_ms: step.latencyMs ?? null,
        }),
        "record a step",
      );
      if (step.kind === "model") {
        try {
          await report(Math.min(90, 5 + step.step * 4), step.tool ? `Reading: ${step.tool}` : "The Tour Builder is working");
        } catch (error) {
          if (!(error instanceof JobCancelled)) throw error;
        }
      }
    },
  });

  const status = STATUS_FOR[result.stopReason] ?? "failed";
  const note = result.stopReason === "finished" && suggestions === 0 ? "The agent finished without proposing anything." : (STOP_SENTENCE[result.stopReason] ?? null);
  must(
    await client
      .from("agent_runs")
      .update({
        status,
        stop_reason: result.stopReason,
        step_count: result.steps,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
        cost_estimate: estimateCost(MODEL_ID, result.inputTokens, result.outputTokens),
        summary: clip(result.text, 4000) || null,
        error: result.error ? clip(result.error, 500) : note,
        finished_at: new Date().toISOString(),
      })
      .eq("id", run.id),
    "finish the run",
  );
  if (result.stopReason === "cancelled") throw new JobCancelled();
  if (result.stopReason === "error") throw new UserError("The AI service didn't answer. Try again in a minute.");
  return { run_id: run.id, suggestions, stop_reason: result.stopReason, steps: result.steps, input_tokens: result.inputTokens, output_tokens: result.outputTokens, note };
}
