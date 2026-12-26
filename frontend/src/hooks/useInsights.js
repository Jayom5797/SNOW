import { useEffect, useState } from "react";
import { backend } from "../lib/backend.js";
import { sinceDay, summarize } from "../lib/insights.js";

/** The anonymous totals of one tour's published video for the last 30 days. status: "loading", "ready", "error". */
export default function useInsights(tourId, enabled = true) {
  const [state, setState] = useState({ status: "loading", summary: null });
  useEffect(() => {
    if (!enabled || !tourId) return undefined;
    let stale = false;
    (async () => {
      const result = await backend.from("tour_view_counts").select("day,kind,key,n").eq("tour_id", tourId).gte("day", sinceDay());
      if (stale) return;
      setState(result.error ? { status: "error", summary: null } : { status: "ready", summary: summarize(result.data) });
    })();
    return () => {
      stale = true;
    };
  }, [tourId, enabled]);
  return state;
}