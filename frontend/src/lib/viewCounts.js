// Anonymous totals for a published video: opened, started, finished, where people stopped, and how long they watched.
//
// What is sent: the share link's slug, a kind and a small key from a fixed list. Nothing else. The request carries no session, no
// cookie and no account id (a plain call with only the site's publishable key), and the database keeps a counter per video, day,
// kind and key (migration 20261226120000). A person who has asked their browser not to be tracked (Do Not Track or Global Privacy
// Control) is not counted at all. The owner's own preview and the export tool's render page never count.
const url = import.meta.env.AMPLIFY_BACKEND_URL;
const publishableKey = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;

export const KINDS = ["view", "play", "finish", "leave", "seconds"];
const MAX_SECONDS = 7200;
const FINISHED_WITHIN_MS = 400;
const LONGEST_GAP_MS = 2500; // a tab that slept for a minute did not watch for a minute

/** True when the browser asks not to be tracked. */
export function trackingRefused(nav = typeof navigator === "undefined" ? {} : navigator, win = typeof window === "undefined" ? {} : window) {
  return nav.doNotTrack === "1" || win.doNotTrack === "1" || nav.msDoNotTrack === "1" || nav.globalPrivacyControl === true;
}

/** The tenth of the video (0 to 9) that a position falls in. */
export const decileOf = (overallMs, totalMs) => (totalMs > 0 ? Math.min(9, Math.max(0, Math.floor((overallMs / totalMs) * 10))) : 0);

/** The request that would be made, or null when it must not be. Pure, so the privacy rules are tested without a network. */
export function buildRequest({ base, key, slug, event, enabled }) {
  if (!enabled || !base || !key || typeof slug !== "string" || !/^[a-z0-9]{6,32}$/.test(slug)) return null;
  if (!event || !KINDS.includes(event.kind)) return null;
  const k = event.kind === "leave" ? String(event.key) : "all";
  if (event.kind === "leave" && !/^[0-9]$/.test(k)) return null;
  const n = event.kind === "seconds" ? Math.round(event.n) : 1;
  if (event.kind === "seconds" && !(n >= 1 && n <= MAX_SECONDS)) return null;
  return {
    url: `${String(base).replace(/\/+$/, "")}/rest/rpc/count_tour_view`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json", apikey: key },
      body: JSON.stringify({ p_slug: slug, p_kind: event.kind, p_key: k, p_n: n }),
      credentials: "omit",
      keepalive: true,
    },
  };
}

/**
 * Turns what the player reports into the few events that are counted. It keeps no identity, only what is needed to count each kind once
 * per visit: opened, started, finished (the viewer got to the end), and on leaving the seconds watched and, if the viewer did not reach
 * the end, the tenth of the video they stopped in.
 */
export function createTracker({ now = () => Date.now() } = {}) {
  let opened = false;
  let played = false;
  let finished = false;
  let left = false;
  let watchedMs = 0;
  let last = null; // { at, playing }
  let position = { overall: 0, total: 0 };
  return {
    open() {
      if (opened) return [];
      opened = true;
      return [{ kind: "view" }];
    },
    update({ playing, overall, total }) {
      const events = [];
      const at = now();
      if (last?.playing) watchedMs += Math.min(Math.max(at - last.at, 0), LONGEST_GAP_MS);
      last = { at, playing: Boolean(playing) };
      position = { overall: Number.isFinite(overall) ? overall : 0, total: Number.isFinite(total) ? total : 0 };
      if (playing && !played) {
        played = true;
        events.push({ kind: "play" });
      }
      if (played && !finished && position.total > 0 && position.overall >= position.total - FINISHED_WITHIN_MS) {
        finished = true;
        events.push({ kind: "finish" });
      }
      return events;
    },
    leave() {
      if (left) return [];
      left = true;
      const events = [];
      const seconds = Math.min(Math.round(watchedMs / 1000), MAX_SECONDS);
      if (seconds >= 1) events.push({ kind: "seconds", n: seconds });
      if (played && !finished && position.total > 0) events.push({ kind: "leave", key: decileOf(position.overall, position.total) });
      return events;
    },
  };
}

async function send(slug, event) {
  const request = buildRequest({ base: url, key: publishableKey, slug, event, enabled: !trackingRefused() });
  if (!request) return;
  try {
    await fetch(request.url, request.init);
  } catch {
    // A count that does not arrive is not worth telling anyone about.
  }
}

export const sendEvents = (slug, events) => Promise.all(events.map((event) => send(slug, event)));
