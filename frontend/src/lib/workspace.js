// The workspace repository of films made from a written idea (migration 20261227100000). A tour belongs to a repository, so a film made without
// GitHub lives in snow/prompt-videos, one per creator. It is not something the creator imported, so lists of imports leave it out.
import { backend } from "./backend.js";

export const WORKSPACE = { owner: "snow", name: "prompt-videos" };

/** Whether a repository row is the creator's prompt workspace. */
export const isWorkspace = (repository) => repository?.github_owner === WORKSPACE.owner && repository?.github_name === WORKSPACE.name;

/** A list of repositories without the workspace, for every place that offers the creator's imports. */
export const withoutWorkspace = (list) => (Array.isArray(list) ? list.filter((repository) => !isWorkspace(repository)) : []);

/** The name to show for a repository: the workspace reads as "Written ideas". */
export const repositoryLabel = (repository) => (isWorkspace(repository) ? "Written ideas" : `${repository?.github_owner}/${repository?.github_name}`);

/** Makes sure the creator has the workspace and returns its repository id. */
export async function ensureWorkspace() {
  const answer = await backend.rpc("ensure_prompt_workspace");
  if (answer.error || typeof answer.data !== "string") return { ok: false, message: "Your workspace for written ideas couldn't be set up. Check your connection and try again." };
  return { ok: true, repositoryId: answer.data };
}
