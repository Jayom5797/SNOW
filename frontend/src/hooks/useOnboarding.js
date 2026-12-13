import { useCallback, useSyncExternalStore } from "react";
import * as walk from "../lib/onboarding.js";

// One copy of the walk's state for the whole page: the button on the dashboard, the offer and the guide all read the same one.
// It lives in localStorage so it survives a reload, and a change in another tab is picked up through the storage event.
const listeners = new Set();
let cached = null;

const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const read = () => {
  if (cached) return cached;
  const store = storage();
  cached = store ? walk.loadState(store) : walk.initialState();
  return cached;
};

const write = (state) => {
  cached = state;
  const store = storage();
  if (store) walk.saveState(store, state);
  listeners.forEach((listener) => listener());
};

const subscribe = (listener) => {
  listeners.add(listener);
  const onStorage = (event) => {
    if (event.key !== walk.STORAGE_KEY) return;
    cached = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

/** Test hook: forget what was read so the next read goes to storage again. */
export const resetOnboardingCache = () => {
  cached = null;
  listeners.forEach((listener) => listener());
};

export default function useOnboarding() {
  const state = useSyncExternalStore(subscribe, read, () => walk.initialState());
  const start = useCallback((options) => write(walk.start(read(), options)), []);
  const next = useCallback(() => write(walk.next(read())), []);
  const back = useCallback(() => write(walk.back(read())), []);
  const leave = useCallback(() => write(walk.leave(read())), []);
  const declineOffer = useCallback(() => write(walk.declineOffer(read())), []);
  return { state, step: walk.currentStep(state), start, next, back, leave, declineOffer };
}
