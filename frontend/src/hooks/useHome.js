import { useCallback, useEffect, useState } from "react";
import { backend } from "../lib/backend.js";
import { describeTours } from "../lib/home.js";
import { withoutWorkspace } from "../lib/workspace.js";

const TOUR_LIMIT = 8;

/**
 * What the dashboard needs: repositories, the newest tours with their progress, and which tours are published.
 * `status` is "loading" only for the first load. When `version` changes (an import finished) the old data stays on
 * screen until the new data arrives, so the page does not flash.
 */
export default function useHome(version) {
  const [state, setState] = useState({ status: "loading", repositories: [], tours: [] });

  const load = useCallback(async () => {
    const [repositories, tours] = await Promise.all([
      backend.from("repositories").select("id,github_owner,github_name,default_branch,created_at,snapshots(status)").order("created_at", { ascending: false }).limit(200),
      backend
        .from("tours")
        .select("id,title,visibility,slug,updated_at,repository:repositories!repository_id(github_owner,github_name),draft:tour_drafts(content)")
        .order("updated_at", { ascending: false })
        .limit(TOUR_LIMIT),
    ]);
    if (repositories.error || tours.error) {
      setState((current) => ({ ...current, status: "error" }));
      return;
    }
    const ids = (tours.data ?? []).map((tour) => tour.id);
    let versions = { data: [] };
    if (ids.length) {
      versions = await backend.from("tour_versions").select("tour_id,version").in("tour_id", ids).order("version", { ascending: false }).limit(500);
      if (versions.error) {
        setState((current) => ({ ...current, status: "error" }));
        return;
      }
    }
    setState({ status: "ready", repositories: withoutWorkspace(repositories.data), tours: describeTours(tours.data, versions.data) });
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  const retry = useCallback(() => {
    setState((current) => ({ ...current, status: "loading" }));
    load();
  }, [load]);

  return { ...state, reload: retry };
}
