import { useCallback, useEffect, useState } from "react";
import { backend } from "../lib/backend.js";

// The caller's diagram library, newest first. With a repository id it lists only that
// repository's diagrams.
//
// status: "loading", "ready", "error"
export default function useDiagrams(repositoryId = null, enabled = true) {
  const [state, setState] = useState({ status: "loading", diagrams: [] });
  const load = useCallback(async () => {
    if (!enabled) return;
    setState((current) => ({ ...current, status: "loading" }));
    let query = backend
      .from("diagrams")
      .select("id,name,repository_id,snapshot_id,content,revision,updated_at,repository:repositories!repository_id(github_owner,github_name)")
      .order("updated_at", { ascending: false })
      .limit(1000);
    if (repositoryId) query = query.eq("repository_id", repositoryId);
    const { data, error } = await query;
    setState(error ? { status: "error", diagrams: [] } : { status: "ready", diagrams: data });
  }, [repositoryId, enabled]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

/** "2 nodes, 1 connection" */
export function describeDiagram(content) {
  const nodes = content?.nodes?.length ?? 0;
  const edges = content?.edges?.length ?? 0;
  return `${nodes === 1 ? "1 node" : `${nodes} nodes`}, ${edges === 1 ? "1 connection" : `${edges} connections`}`;
}
