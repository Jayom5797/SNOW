import { TOUR_LIMITS } from "../../../shared/tour-schema.js";
import { backend } from "./backend.js";

const CREATE_ERRORS = {
  no_ready_snapshot: "That repository has no finished import yet. Import it from the dashboard first.",
  too_many_diagrams: `A repository can have at most ${TOUR_LIMITS.maxDiagramsPerRepository} diagrams. Delete one you don't use.`,
};
const explain = (error) => {
  const known = Object.keys(CREATE_ERRORS).find((code) => String(error?.message).includes(code));
  return known ? CREATE_ERRORS[known] : "The diagram couldn't be created. Check your connection and try again.";
};

/** Makes a diagram (empty unless `content` is given) pinned to the repository's newest finished import. */
export async function createDiagram(repositoryId, name, content = undefined) {
  const { data, error } = await backend.rpc("create_diagram", { p_repository_id: repositoryId, p_name: name.trim(), ...(content ? { p_content: content } : {}) });
  return error ? { ok: false, message: explain(error) } : { ok: true, id: data };
}

/** Copies a diagram, keeping the snapshot it was pinned to so its code references stay true. */
export async function duplicateDiagram(source, name = `${source.name} copy`) {
  const clean = name.trim().slice(0, TOUR_LIMITS.diagramNameLength);
  const { data, error } = await backend
    .from("diagrams")
    .insert({ repository_id: source.repository_id, snapshot_id: source.snapshot_id, name: clean, content: source.content })
    .select("id")
    .single();
  return error ? { ok: false, message: explain(error) } : { ok: true, id: data.id };
}
