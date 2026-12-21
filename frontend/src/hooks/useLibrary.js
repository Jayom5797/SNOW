import { useCallback, useEffect, useState } from "react";
import { backend } from "../lib/backend.js";
// Everything the person owns that the Library lists: repositories, tours (with their drafts, for the scene counts), diagrams, and the
// pictures and recordings that belong to their tours. status: "loading" for the first load only, then "ready" or "error". A reload keeps
// the old rows on screen until the new ones arrive, so the page does not flash.
const EMPTY = { repositories: [], tours: [], diagrams: [], media: [] };
export default function useLibrary() {
  const [state, setState] = useState({ status: "loading", ...EMPTY, truncated: false });
  const load = useCallback(async () => {
    const [repositories, tours, diagrams, media] = await Promise.all([
      backend.from("repositories").select("id,github_owner,github_name,created_at").order("created_at", { ascending: false }).limit(200),
      backend.from("tours").select("id,title,visibility,updated_at,repository_id,draft:tour_drafts(content)").order("updated_at", { ascending: false }).limit(100),
      backend.from("diagrams").select("id,name,repository_id,updated_at,content,repository:repositories!repository_id(github_owner,github_name)").order("updated_at", { ascending: false }).limit(500),
      backend.from("recordings").select("id,tour_id,scene_key,kind,status,size_bytes,duration_ms,created_at,tour:tours!tour_id(title,repository_id)").eq("status", "ready").order("created_at", { ascending: false }).limit(500),
    ]);
    if (repositories.error || tours.error || diagrams.error || media.error) {
      setState((current) => ({ ...current, status: "error" }));
      return;
    }
    setState({
      status: "ready",
      repositories: repositories.data ?? [],
      tours: tours.data ?? [],
      diagrams: diagrams.data ?? [],
      media: media.data ?? [],
      // The lists are capped, so say when a cap was reached rather than show a count that looks complete.
      truncated: (tours.data ?? []).length >= 100 || (diagrams.data ?? []).length >= 500 || (media.data ?? []).length >= 500,
    });
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const retry = useCallback(() => {
    setState((current) => ({ ...current, status: "loading" }));
    load();
  }, [load]);
  return { ...state, reload: retry };
}
