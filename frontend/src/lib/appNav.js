// The navigation of the signed-in app, in ONE place. The top bar of the account pages, the account menu and the Library's rail all read these
// lists, so a page can never be reachable from one and missing from another.
export const APP_LINKS = [
  { to: "/dashboard", label: "Dashboard", short: "Home", icon: "home" },
  { to: "/library", label: "Library", short: "Library", icon: "library" },
  { to: "/make", label: "Make a video", short: "Make", icon: "video" },
  { to: "/tours", label: "Tours", short: "Tours", icon: "tour" },
  { to: "/diagrams", label: "Diagrams", short: "Diagrams", icon: "diagram" },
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
  if (/^\/make(\/|$)/.test(path)) return "/make";
  if (/^\/create(\/|$)/.test(path)) return "/create";
  return path.replace(/\/$/, "") || "/";
}
