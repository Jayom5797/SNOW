import { useCallback, useEffect, useRef, useState } from "react";
import { validateTour } from "../../../shared/tour-schema.js";
import { backend } from "../lib/backend.js";
import { createHistory, restoreTour } from "../lib/history.js";

const SAVE_DELAY_MS = 800;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Loads one tour with its draft and saves edits automatically.
//
// status: "loading", "ready", "missing" (no such tour for this user), "error"
// save:   "saved", "dirty" (a change waiting), "saving", "failed", "conflict", "invalid"
//
// Saves go out one at a time and say which revision they were based on. If the draft changed
// somewhere else in the meantime (another tab), the database applies nothing and the save is
// reported as a "conflict" instead of overwriting the newer work.
export default function useDraft(tourId) {
  const [state, setState] = useState({ status: "loading", tour: null, draft: null, content: null, save: "saved", problems: [], canUndo: false, canRedo: false });
  const latest = useRef(state);
  latest.current = state;
  const revision = useRef(0);
  const inFlight = useRef(false);
  const timer = useRef(null);
  const pending = useRef(false);
  const history = useRef(createHistory());

  const load = useCallback(async () => {
    if (!UUID.test(tourId)) {
      setState({ status: "missing", tour: null, draft: null, content: null, save: "saved", problems: [] });
      return;
    }
    setState((current) => ({ ...current, status: "loading" }));
    const tour = await backend.from("tours").select("id,title,visibility,slug,repository_id,updated_at,repository:repositories!repository_id(github_owner,github_name)").eq("id", tourId).maybeSingle();
    if (tour.error) {
      setState({ status: "error", tour: null, draft: null, content: null, save: "saved", problems: [] });
      return;
    }
    if (!tour.data) {
      setState({ status: "missing", tour: null, draft: null, content: null, save: "saved", problems: [] });
      return;
    }
    const draft = await backend.from("tour_drafts").select("id,snapshot_id,content,revision,snapshot:snapshots!snapshot_id(commit_sha)").eq("tour_id", tourId).maybeSingle();
    if (draft.error || !draft.data) {
      setState({ status: "error", tour: null, draft: null, content: null, save: "saved", problems: [] });
      return;
    }
    revision.current = draft.data.revision;
    history.current.clear();
    setState({ status: "ready", tour: tour.data, draft: draft.data, content: draft.data.content, save: "saved", problems: [], canUndo: false, canRedo: false });
  }, [tourId]);

  useEffect(() => {
    load();
  }, [load]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current) {
      pending.current = true;
      return;
    }
    const { draft, content } = latest.current;
    if (!draft || !content) return;
    const check = validateTour(content);
    if (!check.ok) {
      setState((current) => ({ ...current, save: "invalid", problems: check.errors }));
      return;
    }
    inFlight.current = true;
    pending.current = false;
    setState((current) => ({ ...current, save: "saving", problems: [] }));
    const sent = content;
    const result = await backend.from("tour_drafts").update({ content: sent }).eq("id", draft.id).eq("revision", revision.current).select("revision").maybeSingle();
    inFlight.current = false;
    if (result.error) {
      setState((current) => ({ ...current, save: "failed" }));
      return;
    }
    if (!result.data) {
      // Nothing matched the revision we started from: the draft was saved elsewhere.
      setState((current) => ({ ...current, save: "conflict" }));
      return;
    }
    revision.current = result.data.revision;
    const changedSince = latest.current.content !== sent || pending.current;
    setState((current) => ({ ...current, save: changedSince ? "dirty" : "saved" }));
    if (changedSince) flush();
  }, []);

  // Applies new content: remembered for undo by `record`, saved shortly after.
  const commit = useCallback(
    (next) => {
      latest.current = { ...latest.current, content: next, save: "dirty" };
      setState((current) => ({ ...current, content: next, save: "dirty", canUndo: history.current.canUndo(), canRedo: history.current.canRedo() }));
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  // Applies an edit: `change` receives the current content and returns the new content. Edits
  // with the same `group` made in quick succession (typing in one box) undo as one step.
  const edit = useCallback(
    (change, group = null) => {
      const current = latest.current;
      if (!current.content || current.save === "conflict") return;
      const next = change(current.content);
      if (next === current.content) return;
      history.current.record(current.content, group);
      commit(next);
    },
    [commit],
  );

  const undo = useCallback(() => {
    const current = latest.current;
    if (!current.content || current.save === "conflict") return;
    const previous = history.current.undo(current.content);
    if (previous) commit(restoreTour(previous, current.content));
  }, [commit]);
  const redo = useCallback(() => {
    const current = latest.current;
    if (!current.content || current.save === "conflict") return;
    const next = history.current.redo(current.content);
    if (next) commit(restoreTour(next, current.content));
  }, [commit]);

  const rename = useCallback(
    async (title) => {
      const clean = title.trim();
      if (!clean || clean.length > 120) return { ok: false, message: "Use 1 to 120 characters." };
      const result = await backend.from("tours").update({ title: clean }).eq("id", tourId).select("title").maybeSingle();
      if (result.error || !result.data) return { ok: false, message: "The name couldn't be saved. Try again." };
      setState((current) => ({ ...current, tour: { ...current.tour, title: result.data.title } }));
      return { ok: true };
    },
    [tourId],
  );

  // Leaving with unsaved edits: ask the browser to warn, and try to save as the page goes.
  useEffect(() => {
    const warn = (event) => {
      if (["dirty", "saving", "invalid", "failed"].includes(latest.current.save)) {
        flush();
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (latest.current.save === "dirty") flush();
      clearTimeout(timer.current);
    };
  }, [flush]);

  return { ...state, edit, undo, redo, rename, retry: flush, reload: load };
}
