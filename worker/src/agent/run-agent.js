// The run_agent job: one pass of an agent over one imported repository. It records the run and
// every step, stops cleanly at the loop's limits, and leaves only pending suggestions behind.
import { must } from "../data.js";
import { JobCancelled } from "../import-repo.js";
import { UserError } from "../limits.js";
import { MODEL_ID, STORYBOARD_MODEL_ID } from "./bedrock.js";
import { DEFAULT_LIMITS, asData, estimateCost, runAgentLoop } from "./loop.js";
import { chatSystemPrompt, storyboardSystemPrompt, tourBuilderSystemPrompt } from "./prompts.js";
import { outlineSystemPrompt, sceneSystemPrompt } from "./prompts-scenes.js";
import { createTourBuilderTools } from "./tools.js";
import { checkOutline, sceneGoal } from "../../../shared/storyboard.js";
import { STYLE_IDS, checkStyleRequest, styleBrief } from "../../../shared/styles.js";
import { chooseStyle, styleFromLook } from "./choose-style.js";
import { directFilm } from "./director.js";
import { codeExcerpts, writeStory } from "./story-writer.js";
import { AUDIENCES, cleanAnswers, missingAnswers } from "../../../shared/story.js";
import { PROMPT_MAX } from "../../../shared/treatment.js";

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
const DIRECTOR_SAFE = /^(?:(?:us|global|eu|apac)\.)?(?:amazon|qwen|mistral|zai|deepseek|moonshotai|moonshot|minimax|nvidia|google|meta)\./;

/** The director's run: one plan of a film from the creator's words, kept as a pending suggestion for the creator to read before anything is made. */
async function finishDirect({ client, job, report, bedrock, run, modelId, brief, maxSeconds, styleRequest, styleTokens, evidence }) {
  await report(15, "Planning the film and designing its look");
  const result = await directFilm({ converse: bedrock, modelId, prompt: brief, maxSeconds, styleRequest, evidence: evidence?.brief ?? "", evidenceText: evidence?.figures ?? "", pictures: evidence ? evidence.pictures : null });
  // One of the built-in styles when the creator chose it; otherwise the look the director designed (colours, type, backdrop), checked and clamped.
  const style = !result.ok ? null : styleRequest && STYLE_IDS.includes(styleRequest.id) ? { id: styleRequest.id, chosen_by: "creator" } : styleFromLook(result.treatment.look, { chosenBy: styleRequest?.id === "custom" ? "creator" : "auto", direction: styleRequest?.direction ?? "" });
  const inputTokens = result.inputTokens + styleTokens.inputTokens;
  const outputTokens = result.outputTokens + styleTokens.outputTokens;
  let suggestions = 0;
  if (result.ok) {
    must(await client.from("agent_suggestions").insert({ run_id: run.id, owner_id: job.owner_id, target: "scene", title: clip(result.treatment.title, 120), proposal: { kind: "treatment", title: result.treatment.title, scenes: result.treatment.scenes, ...(style ? { style } : {}) } }), "save the plan");
    suggestions = 1;
  }
  const error = result.ok ? null : clip(`The director's plan did not pass the checks after ${result.attempts} tries: ${result.problems[0] ?? ""}`, 500);
  must(
    await client.from("agent_runs").update({ status: result.ok ? "succeeded" : "stopped", stop_reason: result.ok ? "finished" : "stuck", step_count: result.attempts, input_tokens: inputTokens, output_tokens: outputTokens, cost_estimate: Number((result.cost + estimateCost(modelId, styleTokens.inputTokens, styleTokens.outputTokens)).toFixed(5)), summary: result.ok ? clip(result.treatment.title, 200) : null, error, finished_at: new Date().toISOString() }).eq("id", run.id),
    "finish the run",
  );
  return { run_id: run.id, suggestions, stop_reason: result.ok ? "finished" : "stuck", steps: result.attempts, input_tokens: inputTokens, output_tokens: outputTokens, note: error };
}

// What a film from a repository is made from: the README (wording and figures may come from it), the shape of the project and its pictures. The
// text is wrapped as data so a repository cannot speak as the director. The workspace repository of written ideas has none of it.
async function repositoryEvidence(client, storage, repository, snapshot) {
  if (repository.github_owner === "snow" && repository.github_name === "prompt-videos") return null;
  try {
    const readme = await readmeOf(client, storage, snapshot.id, 6000);
    // Pictures and code are asked for separately: a project with many files would otherwise push its pictures out of the first rows.
    const files = must(await client.from("snapshot_files").select("path,language").eq("snapshot_id", snapshot.id).neq("language", "image").order("path", { ascending: true }).limit(600), "list the files");
    const images = must(await client.from("snapshot_files").select("path,size_bytes").eq("snapshot_id", snapshot.id).eq("language", "image").order("path", { ascending: true }).limit(60), "list the pictures");
    const code = files.map((file) => file.path).filter((path) => path.split("/").length <= 3).slice(0, 70);
    const pictures = images.filter((file) => (file.size_bytes ?? 0) <= 4 * 1024 * 1024).map((file) => file.path).slice(0, 20);
    const brief = [
      `Repository: ${repository.github_owner}/${repository.github_name}`,
      readme ? asData("README", readme, 6000) : "There is no README.",
      asData("files", `Files (up to three folders deep):\n${code.join("\n")}${pictures.length ? `\nPictures in the repository: ${pictures.join(", ")}` : ""}`, 3000),
    ].join("\n");
    return { brief, figures: `${readme}\n${code.join("\n")}`, pictures };
  } catch {
    return null;
  }
}

// The story run: the creator's answers become a script, with one or two facts read from their code. Kept as a pending suggestion that the
// creator reads, changes and approves line by line.
async function finishStory({ client, storage, job, report, bedrock, run, modelId, repository, snapshot, story }) {
  await report(10, "Reading your code");
  const workspace = repository.github_owner === "snow" && repository.github_name === "prompt-videos";
  let evidence = { excerpts: "", linesOf: () => null };
  if (!workspace) {
    const files = must(await client.from("snapshot_files").select("path,language").eq("snapshot_id", snapshot.id).neq("language", "image").order("path", { ascending: true }).limit(600), "list the files");
    evidence = await codeExcerpts({ files, answers: story.answers, read: async (path) => (await storage.get(`snapshots/${snapshot.id}/${path}`)).toString("utf8").slice(0, 60000) });
  }
  await report(40, "Writing your script");
  const result = await writeStory({ converse: bedrock, modelId, answers: story.answers, audience: story.audience, repositoryName: workspace ? null : `${repository.github_owner}/${repository.github_name}`, ...evidence });
  let suggestions = 0;
  if (result.ok) {
    must(await client.from("agent_suggestions").insert({ run_id: run.id, owner_id: job.owner_id, target: "scene", title: "Your script", proposal: { kind: "story-script", lines: result.lines } }), "save the script");
    suggestions = 1;
  }
  const error = result.ok ? null : clip(`The script did not pass the checks after ${result.attempts} tries: ${result.problems[0] ?? ""}`, 500);
  must(
    await client.from("agent_runs").update({ status: result.ok ? "succeeded" : "stopped", stop_reason: result.ok ? "finished" : "stuck", step_count: result.attempts, input_tokens: result.inputTokens, output_tokens: result.outputTokens, cost_estimate: Number(result.cost.toFixed(5)), summary: result.ok ? "Your script" : null, error, finished_at: new Date().toISOString() }).eq("id", run.id),
    "finish the run",
  );
  return { run_id: run.id, suggestions, stop_reason: result.ok ? "finished" : "stuck", steps: result.attempts, input_tokens: result.inputTokens, output_tokens: result.outputTokens, note: error };
}

// The start of the repository's README, for the helper that chooses a style. Missing or unreadable is fine: it then chooses from the brief.
async function readmeOf(client, storage, snapshotId, limit = 1500) {
  try {
    const rows = must(await client.from("snapshot_files").select("path").eq("snapshot_id", snapshotId).in("path", ["README.md", "readme.md", "README.rst", "README.txt", "README"]).limit(1), "find the README");
    if (!rows.length) return "";
    return (await storage.get(`snapshots/${snapshotId}/${rows[0].path}`)).toString("utf8").slice(0, limit);
  } catch {
    return "";
  }
}

// The data service sits behind a firewall that refuses requests which look like attacks. Code is
// full of such text (SQL examples, paths like /etc/passwd), and a repository can contain it on
// purpose. The agent must not die of it, so a refused write is retried without the text.
const isBlocked = (error) => /REQUEST_BLOCKED|firewall|\bWAF\b/i.test(String(error?.message ?? error));
const NOT_SAVED = "[This text was not saved: the data service's firewall refused it because it looks like an attack. The agent still received it.]";

export async function runAgent({ client, storage, job, report, bedrock, limits = {} }) {
  const { agent, repository_id: repositoryId, goal: rawGoal, mode: rawMode, seconds: rawSeconds, outline: rawOutline, index: rawIndex, style: rawStyle } = job.input ?? {};
  // A creator may ask for a short video (the first-video walk asks for 10 seconds). Only whole seconds from 6 to 90 are used.
  const maxSeconds = Number.isInteger(rawSeconds) && rawSeconds >= 6 && rawSeconds <= 90 ? rawSeconds : null;
  if (agent !== "tour_builder") throw new UserError("That kind of agent isn't available yet.");
  // "chat" is a diagram run with a shorter brief, one diagram, and a script to say over it. "outline" and "scene" make a video scene by
  // scene: the outline says what the scenes are, then each scene is built on its own from the outline the creator confirmed.
  // "direct" plans a film from the creator's own words (no code is read): the workspace repository only gives the run a place to live.
  const mode = ["storyboard", "chat", "outline", "scene", "direct", "story"].includes(rawMode) ? rawMode : "diagram";
  const videoMode = mode === "storyboard" || mode === "outline" || mode === "scene";
  const goalMax = mode === "direct" ? PROMPT_MAX : videoMode ? STORYBOARD_GOAL_MAX : GOAL_MAX;
  const brief = typeof rawGoal === "string" ? rawGoal.trim() : "";
  if (!brief || brief.length > goalMax) throw new UserError(videoMode ? `Describe the video in 1 to ${goalMax} characters.` : `Describe what the tour should explain, in 1 to ${goalMax} characters.`);
  // A story is written from the creator's answers. They are checked again here.
  let story = null;
  if (mode === "story") {
    const answers = cleanAnswers(job.input?.story?.answers);
    if (missingAnswers(answers).length) throw new UserError("Answer the questions first, then ask for the script.");
    story = { answers, audience: AUDIENCES[job.input.story.audience] ? job.input.story.audience : "family" };
  }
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
  // The visual style, asked for when the outline is started (a style, Auto, or the creator's own words). A scene is built in the style the
  // creator confirmed with the outline, so only the outline run chooses.
  const styleRequest = checkStyleRequest(mode === "outline" || mode === "direct" ? rawStyle : undefined);
  if (!styleRequest.ok) throw new UserError(styleRequest.message);
  // What the run is recorded as asking: the brief, or for a scene the brief with the outline and the scene to build.
  const goal = mode === "scene" ? sceneGoal({ brief, outline, index: sceneIndex }) : brief;
  // The database keeps at most 1000 characters of what a run was asked. A scene's whole instructions (the brief, the outline, the scene) can be
  // longer, so the run records one line saying which scene it built, and the model is sent all of `goal`.
  const recordedGoal = mode === "scene" ? clip(`Scene ${sceneIndex + 1} of ${outline.scenes.length} (${outline.scenes[sceneIndex].layout}): ${outline.scenes[sceneIndex].purpose}`, 1000) : clip(brief, 1000);
  if (typeof repositoryId !== "string" || !UUID.test(repositoryId)) throw new UserError("Choose one of your imported repositories.");
  if (!bedrock) throw new UserError("The Tour Builder runs in the deployed app. It isn't available on this machine.");

  // Found by id AND owner: a job can only look at its owner's repository.
  const repository = must(await client.from("repositories").select("id,github_owner,github_name").eq("id", repositoryId).eq("owner_id", job.owner_id).maybeSingle(), "load repository");
  if (!repository) throw new UserError("That repository wasn't found.");
  const snapshot = must(await client.from("snapshots").select("id,file_count").eq("repository_id", repositoryId).eq("owner_id", job.owner_id).eq("status", "ready").order("completed_at", { ascending: false }).limit(1).maybeSingle(), "load snapshot");
  if (!snapshot) throw new UserError("That repository has no finished import yet.");

  // The director writes with the same open model as the scene writer (the account's credits cover it); only Amazon and open models are allowed.
  const directorModel = process.env.DIRECTOR_MODEL_ID || process.env.SCENE_CODE_MODEL_ID || STORYBOARD_MODEL_ID;
  if ((mode === "direct" || mode === "story") && (/anthropic|claude/i.test(directorModel) || !DIRECTOR_SAFE.test(directorModel))) throw new Error(`The director refuses model ${directorModel}: it is not on the list the account's credits cover.`);
  const modelId = mode === "direct" || mode === "story" ? directorModel : videoMode ? STORYBOARD_MODEL_ID : MODEL_ID;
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

  if (mode === "story") return finishStory({ client, storage, job, report, bedrock, run, modelId, repository, snapshot, story });

  // Chosen before any scene is written: Auto reads the brief and the README, and says why. It never fails the run.
  let chosen = { style: null, inputTokens: 0, outputTokens: 0 };
  // A film from an idea has its look designed by the director itself (see finishDirect), so nothing is chosen here.
  if (styleRequest.request && mode !== "direct") {
    await report(3, styleRequest.request.id === "auto" ? "Choosing the look of the video" : "Setting up the look of the video");
    // The style is chosen by a small Amazon model: the director's own model (an open model) is not asked to answer in a fixed JSON shape here.
    const styleModel = mode === "direct" ? process.env.STYLE_MODEL_ID || "us.amazon.nova-pro-v1:0" : modelId;
    chosen = await chooseStyle({ converse: bedrock, modelId: styleModel, request: styleRequest.request, brief, repositoryName: `${repository.github_owner}/${repository.github_name}`, overview: await readmeOf(client, storage, snapshot.id) });
  }
  if (mode === "direct") return finishDirect({ client, job, report, bedrock, run, modelId, brief, maxSeconds, styleRequest: styleRequest.request, styleTokens: chosen, evidence: await repositoryEvidence(client, storage, repository, snapshot) });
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
    onProposal: async ({ target, title, proposal: made }) => {
      // The outline carries the style it was written for, so confirming the outline gives the tour its look.
      const proposal = chosen.style && made?.kind === "outline" ? { ...made, style: chosen.style } : made;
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
    goal: chosen.style && mode === "outline" ? `${goal}\n\n${styleBrief(chosen.style)}\nChoose scene layouts and words that suit this look.` : goal,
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
    input_tokens: result.inputTokens + chosen.inputTokens,
    output_tokens: result.outputTokens + chosen.outputTokens,
    cost_estimate: estimateCost(modelId, result.inputTokens + chosen.inputTokens, result.outputTokens + chosen.outputTokens, { cacheRead: result.cacheReadTokens, cacheWrite: result.cacheWriteTokens }),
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
