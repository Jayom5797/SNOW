// The navigation of the signed-in app, in ONE place. The top bar of the account pages and the account menu read these lists, so a page can
// never be reachable from one and missing from the other.
export const APP_LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/library", label: "Library" },
  { to: "/story", label: "Tell my story" },
  { to: "/tours", label: "Tours" },
  { to: "/diagrams", label: "Diagrams" },
];
export const ACCOUNT_LINKS = [
  { to: "/profile", label: "Profile" },
  { to: "/settings", label: "Settings" },
  { to: "/help", label: "Help" },
];

/**
 * Which "page" a path belongs to, for moving focus after a navigation. Moving between the scenes of one tour, or between the steps of one
 * video, stays inside one page, so focus is left where the person put it.
 */
export function pageKey(pathname) {
  const path = String(pathname ?? "");
  if (/^\/tours\/[^/]+(\/scenes\/[^/]+)?\/?$/.test(path)) return "/tours/:id";
  if (/^\/story(\/|$)/.test(path)) return "/story";
  if (/^\/make(\/|$)/.test(path)) return "/make";
  if (/^\/create(\/|$)/.test(path)) return "/create";
  if (/^\/describe(\/|$)/.test(path)) return "/describe";
  return path.replace(/\/$/, "") || "/";
}
