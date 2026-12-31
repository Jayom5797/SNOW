// Moving between pages that belong together (a diagram and the scenes that use it, a scene and its video, a plan and its tour) and
// back again. A page opened from another one carries `?from=<the page it came from>`, and its "Back" goes there. Only paths inside
// this site are accepted, so a link cannot send a person to another site.

const MAX_LENGTH = 300;

/** The path if it is a safe place inside this site, otherwise null. */
export function safeReturn(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_LENGTH) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  // The page may carry its own return address; keep only one level so addresses do not grow with every hop.
  return value;
}

/** `path` with a return address added. `here` is the page the person is on now. A `from` already in `path` is replaced. */
export function withReturn(path, here) {
  const target = safeReturn(path);
  const back = safeReturn(stripReturn(here));
  if (!target) return "/dashboard";
  if (!back) return target;
  const [base, query = ""] = target.split("?");
  const params = new URLSearchParams(query);
  params.set("from", back);
  return `${base}?${params.toString()}`;
}

/** `path` without its own `from`, so a chain of pages does not carry every earlier one. */
export function stripReturn(path) {
  if (typeof path !== "string") return path;
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.delete("from");
  const rest = params.toString();
  return rest ? `${base}?${rest}` : base;
}

/** The safe return address in a search string like "?from=%2Ftours%2F1", or null. */
export function returnFrom(search) {
  return safeReturn(new URLSearchParams(search ?? "").get("from"));
}

/** What to call the place a return address leads to, for a button: "Back to the video", "Back to the diagram". */
export function returnLabel(path) {
  const base = String(path ?? "").split("?")[0];
  if (/^\/diagrams\/[^/]+$/.test(base)) return "Back to the diagram";
  if (base === "/diagrams") return "Back to your diagrams";
  if (/^\/tours\/[^/]+\/scenes\/[^/]+$/.test(base)) return "Back to the scene";
  if (/^\/tours\/[^/]+\/preview$/.test(base)) return "Back to the preview";
  if (/^\/tours\/[^/]+$/.test(base)) return "Back to the video";
  if (base === "/tours") return "Back to your tours";
  if (/^\/make(\/|$)/.test(base)) return "Back to Make a video";
  if (base === "/story") return "Back to your story";
  if (/^\/repositories\//.test(base)) return "Back to the repository";
  if (/^\/agent-runs\//.test(base)) return "Back to the helper's work";
  if (base === "/dashboard") return "Back to the dashboard";
  if (base === "/library") return "Back to the library";
  return "Go back";
}

/** The studio address of a scene. */
export const sceneAddress = (tourId, sceneKey) => `/tours/${tourId}${sceneKey ? `?scene=${encodeURIComponent(sceneKey)}` : ""}`;

/** The diagram page for a diagram, opened from `here`, so its Back button returns to `here`. */
export const diagramAddress = (diagramId, here) => withReturn(`/diagrams/${diagramId}`, here);
