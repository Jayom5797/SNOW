// The run_agent job: one pass of an agent over one imported repository. It records the run and
// every step, stops cleanly at the loop's limits, and leaves only pending suggestions behind.
import { must } from "../data.js";
import { JobCancelled } from "../import-repo.js";
import { UserError } from "../limits.js";
import { MODEL_ID, STORYBOARD_MODEL_ID } from "./bedrock.js";
import { DEFAULT_LIMITS, estimateCost, runAgentLoop } from "./loop.js";
import { chatSystemPrompt, storyboardSystemPrompt, tourBuilderSystemPrompt } from "./prompts.js";
import { outlineSystemPrompt, sceneSystemPrompt } from "./prompts-scenes.js";
import { createTourBuilderTools } from "./tools.js";
import { checkOutline, sceneGoal } from "../../../shared/storyboard.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const GOAL_MAX = 500;
export const STORYBOARD_GOAL_MAX = 800;
export const STORYBOARD_MAX_TOKENS = 500_000;
// Making a video scene by scene: one outline run, then one small run for each scene. A scene reads only what it needs.
export const OUTLINE_MAX_TOKENS = 250_000;
export const SCENE_MAX_TOKENS = 200_000;
const STATUS_FOR = { finished: "succeeded", step_limit: "stopped", token_limit: "stopped", time_limit: "stopped", stuck: "stopped", cancelled: "cancelled", error: "failed" };
const STOP_SENTENCE = {
  step_limit: "The agent used all of its steps before it finished.",
  token_limit: "The agent reached its size limit before it finished.",
  time_limit: "The agent ran out of time before it finished.",
  stuck: "The agent kept sending answers that failed the checks, so the run was stopped early.",
};
const clip = (text, length) => String(text ?? "").slice(0, length);

// The data service sits behind a firewall that refuses requests which look like attacks. Code is
// full of such text (SQL examples, paths like /etc/passwd), and a repository can contain it on
// purpose. The agent must not die of it, so a refused write is retried without the text.
const isBlocked = (error) => /REQUEST_BLOCKED|firewall|\bWAF\b/i.test(String(error?.message ?? error));
const NOT_SAVED = "[This text was not saved: the data service's firewall refused it because it looks like an attack. The agent still received it.]";

export async function runAgent({ client, storage, job, report, bedrock, limits = {} }) {
  const { agent, repository_id: repositoryId, goal: rawGoal, mode: rawMode, seconds: rawSeconds, outline: rawOutline, index: rawIndex } = job.input ?? {};
  // A creator may ask for a short video (the first-video walk asks for 10 seconds). Only whole seconds from 6 to 180 are used.
  const maxSeconds = Number.isInteger(rawSeconds) && rawSeconds >= 6 && rawSeconds <= 180 ? rawSeconds : null;
  if (agent !== "tour_builder") throw new UserError("That kind of agent isn't available yet.");
  // "chat" is a diagram run with a shorter brief, one diagram, and a script to say over it. "outline" and "scene" make a video scene by
  // scene: the outline says what the scenes are, then each scene is built on its own from the outline the creator confirmed.
  const mode = ["storyboard", "chat", "outline", "scene"].includes(rawMode) ? rawMode : "diagram";
  const videoMode = mode === "storyboard" || mode === "outline" || mode === "scene";
  const goalMax = videoMode ? STORYBOARD_GOAL_MAX : GOAL_MAX;
  const brief = typeof rawGoal === "string" ? rawGoal.trim() : "";
  if (!brief || brief.length > goalMax) throw new UserError(videoMode ? `Describe the video in 1 to ${goalMax} characters.` : `Describe what the tour should explain, in 1 to ${goalMax} characters.`);
  // A scene is built from the outline the creator confirmed. The outline is checked again here: the job row is the only thing the worker trusts.
  let outline = null;
  let sceneIndex = null;
  if (mode === "scene") {
    const checked = checkOutline(rawOutline);
    if (!checked.ok) throw new UserError(`The outline can't be built: ${checked.problems[0]}`);
    outline = checked.outline;
    sceneIndex = Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < outline.scenes.length ? rawIndex : null;
    if (sceneIndex === null) throw new UserError("That scene isn't in the outline.");
  }
  // What the run is recorded as asking: the brief, or for a scene the brief with the outline and the scene to build.
  const goal = mode === "scene" ? sceneGoal({ brief, outline, index: sceneIndex }) : brief;
  // The database keeps at most 1000 characters of what a run was asked. A scene's whole instructions (the brief, the outline, the scene) can be
  // longer, so the run records one line saying which scene it built, and the model is sent all of `goal`.
  const recordedGoal = mode === "scene" ? clip(`Scene ${sceneIndex + 1} of ${outline.scenes.length} (${outline.scenes[sceneIndex].layout}): ${outline.scenes[sceneIndex].purpose}`, 1000) : brief;
  if (typeof repositoryId !== "string" || !UUID.test(repositoryId)) throw new UserError("Choose one of your imported repositories.");
  if (!bedrock) throw new UserError("The Tour Builder runs in the deployed app. It isn't available on this machine.");

  // Found by id AND owner: a job can only look at its owner's repository.
  const repository = must(await client.from("repositories").select("id,github_owner,github_name").eq("id", repositoryId).eq("owner_id", job.owner_id).maybeSingle(), "load repository");
  if (!repository) throw new UserError("That repository wasn't found.");
  const snapshot = must(await client.from("snapshots").select("id,file_count").eq("repository_id", repositoryId).eq("owner_id", job.owner_id).eq("status", "ready").order("completed_at", { ascending: false }).limit(1).maybeSingle(), "load snapshot");
  if (!snapshot) throw new UserError("That repository has no finished import yet.");

  const modelId = videoMode ? STORYBOARD_MODEL_ID : MODEL_ID;
  // A video plan reads more and may need a second try, so it gets a larger allowance than a single diagram: and a stronger model, so a plan costs about 50 cents to $1.50.
  const allowance = mode === "storyboard" ? { maxTokens: STORYBOARD_MAX_TOKENS, maxSteps: 36 } : mode === "outline" ? { maxTokens: OUTLINE_MAX_TOKENS, maxSteps: 24, maxFailedInARow: 8 } : mode === "scene" ? { maxTokens: SCENE_MAX_TOKENS, maxSteps: 22, maxFailedInARow: 8, stopAfterProposal: true } : {};
  const effective = { ...DEFAULT_LIMITS, ...allowance, ...limits };
  const run = must(
    await client
      .from("agent_runs")
      .insert({ owner_id: job.owner_id, job_id: job.id, agent, repository_id: repository.id, snapshot_id: snapshot.id, goal: recordedGoal, model: modelId, limits: effective })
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
    mode: mode === "chat" ? "diagram" : mode,
    repositoryName: `${repository.github_owner}/${repository.github_name}`,
    brief,
    purpose: mode === "scene" ? outline.scenes[sceneIndex].purpose : "",
    // Only a picture or result scene keeps its picture; a diagram scene is built from its picture (it must be looked at, not sent).
    picture: mode === "scene" && ["picture", "result"].includes(outline.scenes[sceneIndex].layout) ? outline.scenes[sceneIndex].picture?.path ?? null : null,
    lookAt: mode === "scene" ? outline.scenes[sceneIndex].picture?.path ?? null : null,
    maxSeconds: mode === "storyboard" || mode === "outline" ? maxSeconds : null,
    // A short video still shows how the code fits together: one diagram scene, lit box by box.
    needDiagram: mode === "storyboard" && maxSeconds !== null,
    onProposal: async ({ target, title, proposal }) => {
      const saved = await client.from("agent_suggestions").insert({ run_id: run.id, owner_id: job.owner_id, target, title, proposal });
      // A refusal goes back to the agent as a tool error, so it can propose again in plainer words.
      if (saved.error && isBlocked(saved.error)) throw new Error("That proposal could not be saved because some of its text looks unsafe to the data service. Use plain names and labels, without code or commands in them.");
      must(saved, "save the suggestion");
      suggestions += 1;
    },
  });

  await report(5, mode === "outline" ? "The outline writer is reading the code" : mode === "scene" ? `Building scene ${sceneIndex + 1}` : mode === "storyboard" ? "The storyboard writer is reading the code" : mode === "chat" ? "Looking for the answer in the code" : "The Tour Builder is reading the code");
  const result = await runAgentLoop({
    converse: bedrock,
    model: modelId,
    system: (mode === "outline" ? outlineSystemPrompt : mode === "scene" ? sceneSystemPrompt : mode === "storyboard" ? storyboardSystemPrompt : mode === "chat" ? chatSystemPrompt : tourBuilderSystemPrompt)({ repositoryName: `${repository.github_owner}/${repository.github_name}`, fileCount: snapshot.file_count ?? 0, seconds: mode === "storyboard" || mode === "outline" ? maxSeconds : null }),
    goal,
    tools,
    limits: effective,
    // The job row is the cancel switch: the creator's cancel sets its status.
    isCancelled: async () => {
      const row = must(await client.from("jobs").select("status").eq("id", job.id).maybeSingle(), "check for cancel");
      return row?.status === "cancelled";
    },
    onStep: async (step) => {
      stepNumber += 1;
      const row = {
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
      };
      let stored = await client.from("agent_steps").insert(row);
      // Replace the text a field at a time (the output, then the input, then both), so what the
      // firewall did not object to is still kept.
      if (stored.error && isBlocked(stored.error)) {
        const variants = [{ output: NOT_SAVED }, { input: NOT_SAVED }, { input: NOT_SAVED, output: NOT_SAVED }];
        for (const change of variants) {
          const attempt = { ...row };
          for (const [field, value] of Object.entries(change)) if (row[field] !== null) attempt[field] = value;
          stored = await client.from("agent_steps").insert(attempt);
          if (!stored.error || !isBlocked(stored.error)) break;
        }
      }
      must(stored, "record a step");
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
  const finishing = {
    status,
    stop_reason: result.stopReason,
    step_count: result.steps,
    input_tokens: result.inputTokens,
    output_tokens: result.outputTokens,
    cost_estimate: estimateCost(modelId, result.inputTokens, result.outputTokens, { cacheRead: result.cacheReadTokens, cacheWrite: result.cacheWriteTokens }),
    summary: clip(result.text, 4000) || null,
    error: result.error ? clip(result.error, 500) : note,
    finished_at: new Date().toISOString(),
      };
  let finished = await client.from("agent_runs").update(finishing).eq("id", run.id);
  if (finished.error && isBlocked(finished.error)) finished = await client.from("agent_runs").update({ ...finishing, summary: finishing.summary ? NOT_SAVED : null, error: finishing.error ? NOT_SAVED : null }).eq("id", run.id);
  must(finished, "finish the run");
  if (result.stopReason === "cancelled") throw new JobCancelled();
  if (result.stopReason === "error") throw new UserError("The AI service didn't answer. Try again in a minute.");
  return { run_id: run.id, suggestions, stop_reason: result.stopReason, steps: result.steps, input_tokens: result.inputTokens, output_tokens: result.outputTokens, note };
}
