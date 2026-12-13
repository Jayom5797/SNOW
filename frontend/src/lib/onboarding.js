// The "Start tour" for new people: a guided first video, made from a repository to a share link, pointing at the real controls on the real pages.
// Everything here is plain data and pure functions, so the rules are tested without a browser. The component that draws the ring
// and the card is components/onboarding/TourGuide.jsx. Progress is kept on this device only, under one key.

export const STORAGE_KEY = "codetrail.onboarding";

// The walk is a first video made start to end: about 10 seconds, from a repository to a link that can be shared. Each stop is
// a real step on a real page, in the order a new person does them. Nothing is simulated: the video it makes is theirs.
export const FIRST_VIDEO = {
  seconds: 10,
  brief: "A 10 second video that says what this project does and who it is for. Three short scenes: the name, the main idea, and where to find it.",
};
export const FIRST_RUN_KEY = "codetrail.first.run"; // the plan the walk started (a job id)
export const FIRST_TOUR_KEY = "codetrail.first.tour"; // the tour made from the newest plan (a tour id)

const IN_STUDIO = (pathname) => /^\/tours\/[^/]+/.test(pathname);
const ON_PLAN = (pathname) => /^\/make\/[^/]+$/.test(pathname);

/**
 * One stop of the walk.
 *  - `selectors`: tried in order, the first one that is on screen is circled.
 *  - `path`: the pages the stop makes sense on (a test on the pathname). `null` means any page that has the control.
 *  - `where` / `whereLabel`: a real page to go to when the person is on the wrong one. `whereKey` names a localStorage key that holds
 *    a more exact place (the plan or the tour made by this walk): `/make/<value>` or `/tours/<value>` when it is there.
 *  - `missing`: what to say when the page is right but the control is not on screen (a closed panel on a phone, for example).
 */
export const STEPS = [
  {
    id: "import",
    selectors: ["#import-url", ".home-next"],
    path: (pathname) => pathname === "/dashboard",
    where: "/dashboard",
    whereLabel: "Go to the dashboard",
    title: "Start with some code",
    body: "Paste the address of a public GitHub repository and import it. A small one takes under a minute. If you already imported one, go on to the next stop.",
    missing: "The import form shows up once your workspace has loaded.",
  },
  {
    id: "brief",
    selectors: ['[data-testid="make-form"]', "#make-brief"],
    path: (pathname) => pathname === "/make",
    where: "/make?first=1",
    whereLabel: "Open Make a video",
    title: "Ask for a 10 second video",
    body: "A short brief is already written for you. Change it if you like, then press Make my video and confirm in the window that opens. The helper reads your code and plans three short scenes, and an AI voice reads them.",
    missing: "Import a repository first. This box appears once one is ready.",
  },
  {
    id: "plan",
    selectors: ['[data-testid="agent-progress"]', '[data-testid="make-status"]'],
    path: ON_PLAN,
    where: "/make?first=1",
    whereKey: { key: FIRST_RUN_KEY, prefix: "/make/" },
    whereLabel: "Go to the plan",
    title: "The helper is working",
    body: "It reads your code a few files at a time, writes the scenes, then the voices are made. This usually takes under a minute. You can wait here.",
    missing: "Press Make my video on the previous page to start the plan.",
  },
  {
    id: "ready",
    selectors: ['[data-testid="make-ready"]'],
    path: ON_PLAN,
    where: "/make?first=1",
    whereKey: { key: FIRST_RUN_KEY, prefix: "/make/" },
    whereLabel: "Go to the plan",
    title: "Your video is ready",
    body: "Press Watch to see it, about 10 seconds long. The voice is made by AI and the video says so. If something is off, the next stop shows how to change it.",
    missing: "It appears when the plan and the voices are finished. Wait for the previous stop to end.",
  },
  {
    id: "edit",
    selectors: [".studio__stage"],
    path: IN_STUDIO,
    where: "/tours",
    whereKey: { key: FIRST_TOUR_KEY, prefix: "/tours/" },
    whereLabel: "Open the video in the studio",
    title: "Change a line",
    body: "This is the studio. Press Edit above the stage, click a line of text and change a word. It saves by itself, and Undo at the top takes a change back.",
    missing: "Open the video in the studio to see its stage.",
  },
  {
    id: "voice",
    selectors: ['[data-testid="voice-panel"]', "#tab-steps"],
    path: IN_STUDIO,
    where: "/tours",
    whereKey: { key: FIRST_TOUR_KEY, prefix: "/tours/" },
    whereLabel: "Open the video in the studio",
    title: "Say it differently",
    body: "Each scene has a script. Change the words here and press Make the voice, or record your own voice instead with Record this scene.",
    missing: "The side panel is closed. Open it from the top bar.",
  },
  {
    id: "publish",
    selectors: ["#tab-publish"],
    path: IN_STUDIO,
    where: "/tours",
    whereKey: { key: FIRST_TOUR_KEY, prefix: "/tours/" },
    whereLabel: "Open the video in the studio",
    title: "Publish it",
    body: "Open the Publish tab and press Publish. That saves a frozen copy and gives you a link that anyone can open without an account.",
    missing: "The side panel is closed. Open it from the top bar.",
  },
  {
    id: "share",
    selectors: ['[data-testid="publish-live"]', "#tab-publish"],
    path: IN_STUDIO,
    where: "/tours",
    whereKey: { key: FIRST_TOUR_KEY, prefix: "/tours/" },
    whereLabel: "Open the video in the studio",
    title: "Send it to someone",
    body: "This is your link. Copy it and send it to a person you know. They watch your video without signing in. Press Finish to end the guide.",
    missing: "The link shows here once you have pressed Publish. Go back one stop to do that.",
  },
];

/** Where "Go there" leads: the exact page this walk made, if the browser still has it, and the general page otherwise. */
export function whereFor(step, storage) {
  if (step.whereKey) {
    try {
      const value = storage.getItem(step.whereKey.key);
      if (value && /^[A-Za-z0-9-]{8,64}$/.test(value)) return `${step.whereKey.prefix}${value}`;
    } catch {
      // Blocked storage: use the general page.
    }
  }
  return step.where;
}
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

/**
 * A person with nothing yet (no repository, no tour) who has never seen the guide starts it by themselves, on their first visit
 * to the dashboard. They can leave it at any point. Everyone else gets the offer.
 */
export const shouldAutoStart = (state, { repositories, tours }) => shouldOffer(state) && repositories === 0 && tours === 0;

export const buttonLabel = (state) => {
  if (state.status === "active" || state.status === "dismissed") return state.index > 0 ? "Resume the guide" : "Make my first video";
  if (state.status === "done") return "Run the guide again";
  return "Make my first video";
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

/**
 * A control that is there and can be reached by scrolling: it has a size and is not off to one side (a closed drawer). Being below
 * or above the window only means the page has to scroll to it.
 */
export function isPresent(rect, viewport) {
  if (!rect || rect.width < 4 || rect.height < 4) return false;
  return rect.right > 0 && rect.left < viewport.width;
}
