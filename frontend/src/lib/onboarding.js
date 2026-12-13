// The "Start tour" for new people: a short walk through the app that points at the real controls on the real pages.
// Everything here is plain data and pure functions, so the rules are tested without a browser. The component that draws the ring
// and the card is components/onboarding/TourGuide.jsx. Progress is kept on this device only, under one key.

export const STORAGE_KEY = "codetrail.onboarding";

/**
 * One stop of the walk.
 *  - `selectors`: tried in order, the first one that is on screen is circled.
 *  - `path`: the pages the stop makes sense on (a test on the pathname). `null` means any page that has the control.
 *  - `where` / `whereLabel`: a real page to go to when the person is on the wrong one.
 *  - `missing`: what to say when the page is right but the control is not on screen (a closed panel on a phone, for example).
 */
export const STEPS = [
  {
    id: "next-step",
    selectors: [".home-next"],
    path: (pathname) => pathname === "/dashboard",
    where: "/dashboard",
    whereLabel: "Go to the dashboard",
    title: "Your next step",
    body: "This card says what to do next: import a repository, plan a video, record, publish. It changes as you finish each one.",
    missing: "The card shows up once your workspace has loaded.",
  },
  {
    id: "make-link",
    selectors: ['nav[aria-label="Account"] a[href="/make"]'],
    path: null,
    where: "/dashboard",
    whereLabel: "Go to the dashboard",
    title: "Make a video",
    body: "Describe the video you want in a few lines. A helper reads your code and plans the scenes. You review the plan before anything is made.",
    missing: "The top bar has a Make a video link on every account page.",
  },
  {
    id: "brief",
    selectors: ["#make-brief"],
    path: (pathname) => pathname === "/make",
    where: "/make",
    whereLabel: "Open Make a video",
    title: "Say what the video is for",
    body: "Who it is for and what it should show. Up to 800 characters. The more specific the brief, the closer the plan.",
    missing: "Import a repository first, then this box appears.",
  },
  {
    id: "scenes",
    selectors: [".studio-left"],
    path: (pathname) => /^\/tours\/[^/]+/.test(pathname),
    where: "/tours",
    whereLabel: "Open your tours",
    title: "Scenes",
    body: "One card per scene. Click a card to work on it, and move it with the arrow buttons or by dragging.",
    missing: "The scene list is closed. Open it with the list button in the top bar.",
  },
  {
    id: "stage",
    selectors: [".studio__stage"],
    path: (pathname) => /^\/tours\/[^/]+/.test(pathname),
    where: "/tours",
    whereLabel: "Open your tours",
    title: "The stage",
    body: "Preview shows what viewers will see. Edit lets you change boxes, add pictures and text. Record this scene records your voice over it.",
    missing: "Open a tour and pick a scene to see the stage.",
  },
  {
    id: "voice",
    selectors: ['[data-testid="voice-panel"]', "#tab-steps"],
    path: (pathname) => /^\/tours\/[^/]+/.test(pathname),
    where: "/tours",
    whereLabel: "Open your tours",
    title: "Voice and next steps",
    body: "The Next steps tab lists what the selected scene is ready for. Its Voice section has an AI voice read the script, or you record your own.",
    missing: "The side panel is closed. Open it from the top bar.",
  },
  {
    id: "chat",
    selectors: ["#tab-chat"],
    path: (pathname) => /^\/tours\/[^/]+/.test(pathname),
    where: "/tours",
    whereLabel: "Open your tours",
    title: "Ask about the code",
    body: "Ask how a part works. You get one diagram with real lines behind each box, and a script to say over it. Nothing changes until you press a button.",
    missing: "The side panel is closed. Open it from the top bar.",
  },
  {
    id: "timeline",
    selectors: [".studio-timeline"],
    path: (pathname) => /^\/tours\/[^/]+/.test(pathname),
    where: "/tours",
    whereLabel: "Open your tours",
    title: "The timeline",
    body: "Scenes, highlights, captions and narration on one line. Click to place the playhead, drag a scene's edge to trim it. Undo covers all of it.",
    missing: "Open a tour to see its timeline.",
  },
  {
    id: "publish",
    selectors: ["#tab-publish"],
    path: (pathname) => /^\/tours\/[^/]+/.test(pathname),
    where: "/tours",
    whereLabel: "Open your tours",
    title: "Publish",
    body: "Publishing saves a frozen copy and gives you a link anyone can open without an account. Later edits do not change it until you publish again.",
    missing: "The side panel is closed. Open it from the top bar.",
  },
];

export const STATUSES = ["idle", "active", "done", "dismissed"];

export const initialState = () => ({ status: "idle", index: 0, offered: false });

const clampIndex = (index) => (Number.isInteger(index) ? Math.min(Math.max(index, 0), STEPS.length - 1) : 0);

/** Reads what was saved. Anything unexpected becomes the initial state: a broken value must never block the app. */
export function parseState(raw) {
  if (!raw) return initialState();
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return initialState();
    return {
      status: STATUSES.includes(value.status) ? value.status : "idle",
      index: clampIndex(value.index),
      offered: value.offered === true,
    };
  } catch {
    return initialState();
  }
}

export const loadState = (storage) => {
  try {
    return parseState(storage.getItem(STORAGE_KEY));
  } catch {
    return initialState();
  }
};

export const saveState = (storage, state) => {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be full or blocked. The walk then lasts only for this visit, which is fine.
  }
};

export const isActive = (state) => state.status === "active";
export const currentStep = (state) => (isActive(state) ? STEPS[clampIndex(state.index)] : null);

/** Begin at the first stop, or carry on where the person stopped when the walk was left unfinished. */
export const start = (state, { fresh = false } = {}) => ({
  status: "active",
  index: fresh || state.status === "done" || state.status === "idle" ? 0 : clampIndex(state.index),
  offered: true,
});

export const next = (state) => (state.index >= STEPS.length - 1 ? { ...state, status: "done" } : { ...state, index: state.index + 1 });
export const back = (state) => ({ ...state, index: clampIndex(state.index - 1) });
/** Leaving early keeps the place, so "Resume" can offer it again. */
export const leave = (state) => ({ ...state, status: "dismissed" });
/** "No thanks" on the first-visit offer: the offer never comes back by itself. */
export const declineOffer = (state) => ({ ...state, status: state.status === "idle" ? "dismissed" : state.status, offered: true });

/** The first-visit offer shows only to someone who has never seen it and is not already in the walk. */
export const shouldOffer = (state) => state.status === "idle" && !state.offered;

export const buttonLabel = (state) => {
  if (state.status === "active" || state.status === "dismissed") return state.index > 0 ? "Resume the tour" : "Take the tour";
  if (state.status === "done") return "Take the tour again";
  return "Take the tour";
};

/**
 * What the card should say for a stop, given where the person is and what was found on the page.
 *  - "ready":   the control is on screen, circle it.
 *  - "wrong-page": this stop belongs on another page, offer the way there.
 *  - "waiting": the page is right and the control may still be loading.
 *  - "hidden":  the page is right, nothing turned up after waiting, explain why.
 */
export function stepMode(step, { pathname, found, waited }) {
  if (found) return "ready";
  if (step.path && !step.path(pathname)) return "wrong-page";
  return waited ? "hidden" : "waiting";
}

/**
 * Where to put the card next to a circled box. Pure arithmetic on rectangles.
 * Narrow screens get a sheet along the bottom edge instead, because there is no room beside anything.
 */
export function placeCard(rect, card, viewport, gap = 14) {
  if (viewport.width < 640) return { placement: "sheet", top: null, left: null };
  const room = {
    bottom: viewport.height - rect.bottom,
    top: rect.top,
    right: viewport.width - rect.right,
    left: rect.left,
  };
  const fitsBelow = room.bottom >= card.height + gap;
  const fitsAbove = room.top >= card.height + gap;
  const fitsRight = room.right >= card.width + gap;
  const fitsLeft = room.left >= card.width + gap;
  const clampLeft = (left) => Math.min(Math.max(left, 12), viewport.width - card.width - 12);
  const clampTop = (top) => Math.min(Math.max(top, 12), viewport.height - card.height - 12);
  const alongX = clampLeft(rect.left + rect.width / 2 - card.width / 2);
  const alongY = clampTop(rect.top + rect.height / 2 - card.height / 2);
  if (fitsBelow) return { placement: "below", top: rect.bottom + gap, left: alongX };
  if (fitsAbove) return { placement: "above", top: rect.top - card.height - gap, left: alongX };
  if (fitsRight) return { placement: "right", top: alongY, left: rect.right + gap };
  if (fitsLeft) return { placement: "left", top: alongY, left: rect.left - card.width - gap };
  // The circled part is nearly the whole screen (the stage, the timeline). Sit inside its lower corner instead.
  return { placement: "inside", top: clampTop(viewport.height - card.height - 24), left: clampLeft(viewport.width - card.width - 24) };
}

/** A circled box that has no size, or sits wholly outside the window, is treated as not on screen. */
export function isOnScreen(rect, viewport) {
  if (!rect || rect.width < 4 || rect.height < 4) return false;
  return rect.bottom > 0 && rect.right > 0 && rect.top < viewport.height && rect.left < viewport.width;
}
