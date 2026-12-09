import { useCallback, useEffect, useRef, useState } from "react";
import { validateDiagram } from "../../../shared/tour-schema.js";
import { backend } from "../lib/backend.js";

const SAVE_DELAY_MS = 800;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const BLANK = { status: "loading", diagram: null, content: null, usage: 0, save: "saved", problems: [] };

// Loads one library diagram and saves edits automatically, the same way useDraft does for a
// tour: one save at a time, each saying which revision it started from, so a second tab can
// never be overwritten silently.
//
// status: "loading", "ready", "missing" (no such diagram for this user), "error"
// save:   "saved", "dirty", "saving", "failed", "conflict", "invalid"
export default function useDiagram(diagramId) {
  const [state, setState] = useState(BLANK);
  const latest = useRef(state);
  latest.current = state;
  const revision = useRef(0);
  const inFlight = useRef(false);
  const timer = useRef(null);
  const pending = useRef(false);

  const load = useCallback(async () => {
    if (!UUID.test(diagramId)) {
      setState({ ...BLANK, status: "missing" });
      return;
    }
    setState((current) => ({ ...current, status: "loading" }));
    const row = await backend.from("diagrams").select("id,name,repository_id,snapshot_id,content,revision,repository:repositories!repository_id(github_owner,github_name),snapshot:snapshots!snapshot_id(commit_sha)").eq("id", diagramId).maybeSingle();
    if (row.error) {
      setState({ ...BLANK, status: "error" });
      return;
    }
    if (!row.data) {
      setState({ ...BLANK, status: "missing" });
      return;
    }
    const usage = await backend.rpc("diagram_usage", { p_diagram_id: diagramId });
    revision.current = row.data.revision;
    setState({ status: "ready", diagram: row.data, content: row.data.content, usage: usage.error ? 0 : (usage.data ?? 0), save: "saved", problems: [] });
  }, [diagramId]);

  useEffect(() => {
    load();
  }, [load]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current) {
      pending.current = true;
      return;
    }
    const { diagram, content } = latest.current;
    if (!diagram || !content) return;
    const check = validateDiagram(content);
    if (!check.ok) {
      setState((current) => ({ ...current, save: "invalid", problems: check.errors }));
      return;
    }
    inFlight.current = true;
    pending.current = false;
    setState((current) => ({ ...current, save: "saving", problems: [] }));
    const sent = content;
    const result = await backend.from("diagrams").update({ content: sent }).eq("id", diagram.id).eq("revision", revision.current).select("revision").maybeSingle();
    inFlight.current = false;
    if (result.error) {
      setState((current) => ({ ...current, save: "failed" }));
      return;
    }
    if (!result.data) {
      setState((current) => ({ ...current, save: "conflict" }));
      return;
    }
    revision.current = result.data.revision;
    const changedSince = latest.current.content !== sent || pending.current;
    setState((current) => ({ ...current, save: changedSince ? "dirty" : "saved" }));
    if (changedSince) flush();
  }, []);

  // `change` receives the current content ({nodes, edges}) and returns the new content.
  const edit = useCallback(
    (change) => {
      setState((current) => {
        if (!current.content || current.save === "conflict") return current;
        return { ...current, content: change(current.content), save: "dirty" };
      });
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  const rename = useCallback(
    async (name) => {
      const clean = name.trim();
      if (!clean || clean.length > 120) return { ok: false, message: "Use 1 to 120 characters." };
      const result = await backend.from("diagrams").update({ name: clean }).eq("id", diagramId).select("name").maybeSingle();
      if (result.error || !result.data) return { ok: false, message: "The name couldn't be saved. Try again." };
      setState((current) => ({ ...current, diagram: { ...current.diagram, name: result.data.name } }));
      return { ok: true };
    },
    [diagramId],
  );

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

  return { ...state, edit, rename, retry: flush, reload: load };
}
