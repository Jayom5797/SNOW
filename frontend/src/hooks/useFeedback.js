import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "../lib/backend.js";
import { pinErrorMessage } from "../lib/feedback.js";

/**
 * For a viewer of a published tour: send a note, and remember the ones sent on this visit. Nothing is read back from the
 * server, because only the author can read notes.
 */
export function usePinSender(slug, version) {
  const [sent, setSent] = useState([]);
  const send = useCallback(
    async ({ sceneKey, sceneNumber, atMs, body, name }) => {
      const { data, error } = await backend.rpc("add_feedback_pin", { p_slug: slug, p_version: version, p_scene_key: sceneKey, p_at_ms: Math.max(0, Math.round(atMs)), p_body: body, p_name: name });
      if (error) return { ok: false, message: pinErrorMessage(error) };
      setSent((current) => [...current, { id: data?.id ?? `${Date.now()}`, sceneNumber, atMs, body }]);
      return { ok: true };
    },
    [slug, version],
  );
  return { send, sent };
}

const POLL_MS = 15000;

/**
 * For the author: the notes on a tour, read again every 15 seconds while the page is visible, so a note a viewer just sent
 * shows up without a reload. `resolve` and `remove` change the list at once and put it back if the server refuses.
 */
export function useFeedbackPins(tourId) {
  const [state, setState] = useState({ status: "loading", pins: [] });
  const stale = useRef(false);

  const load = useCallback(async () => {
    const { data, error } = await backend.from("feedback_pins").select("id,version,scene_key,at_ms,body,author_name,created_at,resolved_at").eq("tour_id", tourId).order("created_at", { ascending: false }).limit(300);
    if (stale.current) return;
    if (error) setState((current) => ({ status: current.pins.length ? "ready" : "error", pins: current.pins }));
    else setState({ status: "ready", pins: data ?? [] });
  }, [tourId]);

  useEffect(() => {
    stale.current = false;
    setState({ status: "loading", pins: [] });
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    return () => {
      stale.current = true;
      clearInterval(timer);
    };
  }, [load]);

  const resolve = useCallback(
    async (id, resolved) => {
      const stamp = resolved ? new Date().toISOString() : null;
      let before = null;
      setState((current) => {
        before = current.pins;
        return { ...current, pins: current.pins.map((pin) => (pin.id === id ? { ...pin, resolved_at: stamp } : pin)) };
      });
      const { error } = await backend.from("feedback_pins").update({ resolved_at: stamp }).eq("id", id);
      if (error) {
        setState((current) => ({ ...current, pins: before ?? current.pins }));
        return false;
      }
      return true;
    },
    [],
  );

  const remove = useCallback(async (id) => {
    let before = null;
    setState((current) => {
      before = current.pins;
      return { ...current, pins: current.pins.filter((pin) => pin.id !== id) };
    });
    const { error } = await backend.from("feedback_pins").delete().eq("id", id);
    if (error) {
      setState((current) => ({ ...current, pins: before ?? current.pins }));
      return false;
    }
    return true;
  }, []);

  return { ...state, reload: load, resolve, remove };
}
