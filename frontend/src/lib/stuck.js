// Anonymous totals of where people leave the start tour or are offered a hint. Off until the person turns it on in Settings.
//
// What is sent: a kind and a name from a fixed list, for example ("tour_leave", "chat"). Nothing else. The request carries no
// session, no cookie and no account id (a plain call with only the site's publishable key), and the database keeps one
// counter per day, kind and name (see migration 20261213200000). The mood reading licence allows only totals that identify
// no one, which is why this goes through its own plain request and not through the signed-in client.

export const SETTING_KEY = "codetrail.stuck";

const url = import.meta.env.AMPLIFY_BACKEND_URL;
const publishableKey = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;

export const KINDS = ["tour_leave", "tour_finish", "mood_hint"];
export const MOODS = ["confused", "frustrated", "lost"];

export const isOn = (storage) => {
  try {
    return storage.getItem(SETTING_KEY) === "on";
  } catch {
    return false;
  }
};

export const setOn = (storage, on) => {
  try {
    if (on) storage.setItem(SETTING_KEY, "on");
    else storage.removeItem(SETTING_KEY);
  } catch {
    // Blocked storage means the setting cannot be kept, so nothing is ever sent.
  }
};

/** The request that would be made, or null when it must not be. Pure, so the privacy rules are tested without a network. */
export function buildRequest({ base, key, kind, name, enabled }) {
  if (!enabled || !base || !key) return null;
  if (!KINDS.includes(kind) || typeof name !== "string" || name.length < 1 || name.length > 40) return null;
  return {
    url: `${String(base).replace(/\/+$/, "")}/rest/rpc/count_stuck`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json", apikey: key },
      body: JSON.stringify({ p_kind: kind, p_key: name }),
      credentials: "omit",
      keepalive: true,
    },
  };
}

async function send(kind, name) {
  let enabled = false;
  try {
    enabled = isOn(window.localStorage);
  } catch {
    enabled = false;
  }
  const request = buildRequest({ base: url, key: publishableKey, kind, name, enabled });
  if (!request) return;
  try {
    await fetch(request.url, request.init);
  } catch {
    // A count that does not arrive is not worth telling anyone about.
  }
}

export const recordLeft = (stepId) => send("tour_leave", stepId);
export const recordFinished = () => send("tour_finish", "all");
export const recordHint = (mood) => (MOODS.includes(mood) ? send("mood_hint", mood) : Promise.resolve());
